import type { ProviderService } from './providerService.js';
import type { SettingsService } from './settings.js';
import type { EventBus } from '../events/eventBus.js';
import type { AuditLog } from './audit.js';
import { NOT_A_WRITER, writerRank } from '../providers/routing.js';

/**
 * Finds the models a provider offers and adds the ones that can write, so the owner only gives a key (Groq) or connects Ollama and
 * the gateway has several models to switch between when one is rate-limited. Only for providers with no per-token bill here (Groq's
 * free tier, a local Ollama): a paid provider's models are left for the owner to choose, so nothing starts spending on its own.
 * Never removes a model the owner added, and replaces the default only when it cannot write (for example a prompt-guard model).
 */
export const AUTO_DISCOVER_KINDS = new Set(['groq', 'ollama']);
export const MAX_AUTO_MODELS = 6;
export interface DiscoveryResult { providerId: string; found: number; added: string[]; defaultSet: string | null; skipped?: string; error?: string }

export class ModelDiscovery {
  constructor(private providers: ProviderService, private settings: SettingsService, private bus: EventBus, private audit: AuditLog) {}

  /** Writers among `models`, strongest first (a list of known names, not a benchmark), at most MAX_AUTO_MODELS. */
  static pick(models: string[]): string[] {
    return [...new Set(models)].filter((m) => !NOT_A_WRITER.test(m)).sort((a, b) => writerRank(a) - writerRank(b) || a.localeCompare(b)).slice(0, MAX_AUTO_MODELS);
  }

  async discover(providerId: string): Promise<DiscoveryResult> {
    const prov = this.providers.list().find((p) => p.id === providerId);
    if (!prov) return { providerId, found: 0, added: [], defaultSet: null, skipped: 'provider not found' };
    if (!AUTO_DISCOVER_KINDS.has(prov.kind)) return { providerId, found: 0, added: [], defaultSet: null, skipped: `${prov.kind} models are chosen by you, so nothing spends on its own` };
    let models: string[];
    try { models = await this.providers.listModels(providerId); }
    catch (e) { return { providerId, found: 0, added: [], defaultSet: null, error: (e as Error).message.slice(0, 300) }; }
    const have = new Set(this.providers.listModelConfigs().filter((m) => m.providerId === providerId).map((m) => m.model));
    const added: string[] = [];
    for (const model of ModelDiscovery.pick(models)) {
      if (have.has(model)) continue;
      this.providers.createModelConfig({ providerId, model, label: `${model} (found automatically)` }); added.push(model);
    }
    const defaultSet = this.fixDefault();
    if (added.length || defaultSet) {
      this.audit.log('system', 'model.discover', providerId, { added, defaultSet });
      this.bus.emit({ type: 'models.discovered', payload: { providerId, added, defaultSet } });
    }
    return { providerId, found: models.length, added, defaultSet };
  }

  async discoverAll(): Promise<DiscoveryResult[]> {
    const out: DiscoveryResult[] = [];
    for (const p of this.providers.list()) if (AUTO_DISCOVER_KINDS.has(p.kind)) out.push(await this.discover(p.id));
    return out;
  }

  /** The default must be able to write: unset, missing or a non-writer → the strongest writer (cloud before local). Returns the new model. */
  private fixDefault(): string | null {
    const s = this.settings.get(); const cur = s.defaultModelConfigId ? this.providers.getModelConfig(s.defaultModelConfigId) : null;
    if (cur && !NOT_A_WRITER.test(cur.model)) return null;
    const best = this.providers.listModelConfigs().map((m) => this.providers.getModelConfig(m.id)!).filter((m) => m && !NOT_A_WRITER.test(m.model))
      .sort((a, b) => Number(a.kind === 'ollama') - Number(b.kind === 'ollama') || writerRank(a.model) - writerRank(b.model))[0];
    if (!best) return null;
    this.settings.patch({ defaultModelConfigId: best.id }); return best.model;
  }
}
