import os from 'node:os';
import type { ProviderService } from './providerService.js';
import type { SettingsService } from './settings.js';
import type { EventBus } from '../events/eventBus.js';
import { FoundryError } from '../errors.js';

/**
 * Free, local AI by default. Detects Ollama on this computer, recommends a model that fits its memory, downloads it on request and
 * connects it as the default model — no account, no key, no cost per use. Nothing here is required: without Ollama, Foundry still
 * runs on its built-in rules and says so.
 */
export interface LocalModel { name: string; sizeGb: number }
export interface LocalAiStatus {
  running: boolean; baseUrl: string; models: LocalModel[]; connected: string | null;
  memoryGb: number; recommended: { model: string; sizeGb: number; why: string };
  pulling: { model: string; percent: number | null; status: string; error: string | null } | null;
  installUrl: string;
}
const RECOMMEND = (memGb: number) => memGb >= 15
  ? { model: 'qwen2.5:7b', sizeGb: 4.7, why: `This computer has ${memGb.toFixed(0)} GB of memory, enough for a 7-billion-parameter model that writes well and follows formats reliably.` }
  : { model: 'llama3.2:3b', sizeGb: 2.0, why: `This computer has ${memGb.toFixed(0)} GB of memory, so a small 3-billion-parameter model keeps things responsive. Expect simpler writing than a larger model.` };

export class LocalAiService {
  fetchImpl: typeof fetch = (...a) => fetch(...a);
  private pull: LocalAiStatus['pulling'] = null;
  constructor(private providers: ProviderService, private settings: SettingsService, private bus: EventBus, public baseUrl = process.env.OLLAMA_URL || 'http://127.0.0.1:11434') {}

  private async tags(): Promise<LocalModel[] | null> {
    try {
      const r = await this.fetchImpl(`${this.baseUrl}/api/tags`, { signal: AbortSignal.timeout(1500) });
      if (!r.ok) return null; const j = await r.json() as { models?: { name: string; size?: number }[] };
      return (j.models ?? []).map((m) => ({ name: m.name, sizeGb: +((m.size ?? 0) / 1e9).toFixed(1) }));
    } catch { return null; }
  }
  private ollamaProvider() { return this.providers.list().find((p) => p.kind === 'ollama') ?? null; }
  private connectedModel(): string | null {
    const prov = this.ollamaProvider(); if (!prov) return null;
    const def = this.settings.get().defaultModelConfigId; const mcs = this.providers.listModelConfigs().filter((m) => m.providerId === prov.id);
    return (mcs.find((m) => m.id === def) ?? mcs[0])?.model ?? null;
  }
  async status(): Promise<LocalAiStatus> {
    const models = await this.tags(); const memoryGb = os.totalmem() / 1e9;
    return { running: models !== null, baseUrl: this.baseUrl, models: models ?? [], connected: this.connectedModel(), memoryGb: +memoryGb.toFixed(1), recommended: RECOMMEND(memoryGb), pulling: this.pull, installUrl: 'https://ollama.com/download' };
  }

  /** Use an installed local model. It becomes the default when no other default is set (or when `makeDefault`). */
  async connect(model: string, makeDefault = false): Promise<LocalAiStatus> {
    const models = await this.tags();
    if (models === null) throw new FoundryError('missing_input', 'Ollama is not running on this computer. Open the Ollama app (or run "ollama serve"), then try again.');
    if (!models.some((m) => m.name === model || m.name === `${model}:latest`)) throw new FoundryError('missing_input', `The model “${model}” is not downloaded yet.`);
    let prov = this.ollamaProvider();
    if (!prov) prov = this.providers.create({ kind: 'ollama', name: 'Ollama (local, free)', baseUrl: `${this.baseUrl}/v1` });
    const mc = this.providers.listModelConfigs().find((m) => m.providerId === prov!.id && m.model === model) ?? this.providers.createModelConfig({ providerId: prov.id, model, label: `${model} (local)` });
    const s = this.settings.get();
    if (makeDefault || !s.defaultModelConfigId || !this.providers.getModelConfig(s.defaultModelConfigId)) this.settings.patch({ defaultModelConfigId: mc.id });
    this.bus.emit({ type: 'localai.updated', payload: { connected: model } });
    return this.status();
  }

  /** At start: if no model is set up yet and Ollama already has a model, connect it — the free path needs zero clicks. */
  async autoConnect(): Promise<string | null> {
    if (this.providers.hasAnyModel()) return null;
    const models = await this.tags(); if (!models?.length) return null;
    const pick = models.find((m) => /qwen2\.5|llama3|gemma|mistral|phi/i.test(m.name) && !/embed/i.test(m.name)) ?? models.find((m) => !/embed/i.test(m.name));
    if (!pick) return null;
    await this.connect(pick.name, true); return pick.name;
  }

  /** Download a model through Ollama, with progress; connects it when done. */
  startPull(model: string) {
    if (this.pull && !this.pull.error && this.pull.percent !== 100) throw new FoundryError('bad_request', `Already downloading ${this.pull.model}`);
    if (!/^[a-z0-9][a-z0-9._-]*(:[a-z0-9._-]+)?$/i.test(model)) throw new FoundryError('bad_request', 'That is not a valid model name');
    this.pull = { model, percent: 0, status: 'starting', error: null };
    void (async () => {
      try {
        const r = await this.fetchImpl(`${this.baseUrl}/api/pull`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: model, stream: true }) });
        if (!r.ok || !r.body) throw new Error(`Ollama answered HTTP ${r.status}`);
        const reader = r.body.getReader(); const dec = new TextDecoder(); let buf = '';
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true }); let i: number;
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!line) continue;
            const j = JSON.parse(line) as { status?: string; total?: number; completed?: number; error?: string };
            if (j.error) throw new Error(j.error);
            this.pull = { model, status: j.status ?? 'downloading', percent: j.total ? Math.round(((j.completed ?? 0) / j.total) * 100) : this.pull?.percent ?? null, error: null };
            this.bus.emit({ type: 'localai.pull', payload: { ...this.pull } });
          }
        }
        this.pull = { model, percent: 100, status: 'done', error: null };
        await this.connect(model);
      } catch (e) { this.pull = { model, percent: this.pull?.percent ?? null, status: 'failed', error: (e as Error).message.slice(0, 300) }; }
      this.bus.emit({ type: 'localai.pull', payload: { ...this.pull } });
    })();
    return this.pull;
  }
}
