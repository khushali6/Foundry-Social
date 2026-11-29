import type { ModelConfigDto, ProviderDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { SecretBox } from '../security/crypto.js';
import { keyHint, redact } from '../security/redact.js';
import { newId, nowIso } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import type { ProviderAdapter, Connection } from '../providers/types.js';
import { PRESETS, presetFor } from '../providers/types.js';
import { OpenAICompatAdapter } from '../providers/openaiCompat.js';
import { GeminiAdapter } from '../providers/gemini.js';
import { AnthropicAdapter } from '../providers/anthropic.js';
import type { MockAdapter } from '../providers/mock.js';
import type { AuditLog } from './audit.js';

interface ProviderRow { id: string; kind: string; name: string; base_url: string; credential_id: string | null; created_at: string }

export class ProviderService {
  private adapters = new Map<string, ProviderAdapter>();
  constructor(private db: DB, private box: SecretBox, private audit: AuditLog, private workspaceId: string, private lookup: (name: string) => string | null = (n) => process.env[n] || null) {
    for (const k of ['openai', 'groq', 'openrouter', 'ollama', 'openai_compatible']) this.adapters.set(k, new OpenAICompatAdapter(k));
    this.adapters.set('gemini', new GeminiAdapter());
    this.adapters.set('anthropic', new AnthropicAdapter());
  }
  registerAdapter(a: ProviderAdapter) { this.adapters.set(a.kind, a); }
  adapterFor(kind: string): ProviderAdapter {
    const a = this.adapters.get(kind);
    if (!a) throw new FoundryError('bad_request', `No adapter registered for provider kind "${kind}"`);
    return a;
  }
  mock(): MockAdapter | undefined { return this.adapters.get('mock') as MockAdapter | undefined; }
  presets() { return PRESETS; }

  private envKeyFor(kind: string): string | null {
    const p = presetFor(kind);
    const names = [p?.envVar, kind === 'gemini' ? 'GOOGLE_API_KEY' : null].filter(Boolean) as string[];
    for (const n of names) { const v = this.lookup(n); if (v) return v; }
    return null;
  }
  private toDto(r: ProviderRow): ProviderDto {
    let hint: string | null = null; let source: ProviderDto['keySource'] = 'none';
    if (r.credential_id) { hint = (this.db.prepare('SELECT hint FROM credentials WHERE id=?').get(r.credential_id) as { hint: string } | undefined)?.hint ?? null; source = 'stored'; }
    else if (this.envKeyFor(r.kind)) { source = 'env'; hint = keyHint(this.envKeyFor(r.kind)!); }
    return { id: r.id, kind: r.kind as ProviderDto['kind'], name: r.name, baseUrl: r.base_url, hasCredential: source !== 'none', keyHint: hint, keySource: source, createdAt: r.created_at };
  }
  list(): ProviderDto[] { return (this.db.prepare('SELECT * FROM model_providers ORDER BY created_at').all() as ProviderRow[]).map((r) => this.toDto(r)); }
  get(id: string): ProviderDto | null { const r = this.db.prepare('SELECT * FROM model_providers WHERE id=?').get(id) as ProviderRow | undefined; return r ? this.toDto(r) : null; }

  create(input: { kind: string; name: string; baseUrl?: string; apiKey?: string }): ProviderDto {
    const preset = presetFor(input.kind);
    if (!preset && !this.adapters.has(input.kind)) throw new FoundryError('bad_request', `Unknown provider kind ${input.kind}`);
    const id = newId('prov');
    let credId: string | null = null;
    if (input.apiKey) credId = this.storeCredential(input.apiKey);
    this.db.prepare('INSERT INTO model_providers (id,workspace_id,kind,name,base_url,credential_id,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, this.workspaceId, input.kind, input.name, (input.baseUrl ?? preset?.baseUrl ?? '').replace(/\/+$/, ''), credId, nowIso());
    this.audit.log('user', 'provider.create', id, { kind: input.kind, name: input.name, credential: !!credId });
    return this.get(id)!;
  }
  update(id: string, p: { name?: string; baseUrl?: string; apiKey?: string }): ProviderDto {
    const row = this.db.prepare('SELECT * FROM model_providers WHERE id=?').get(id) as ProviderRow | undefined;
    if (!row) throw new FoundryError('missing_input', 'Provider not found');
    if (p.apiKey) {
      const credId = this.storeCredential(p.apiKey);
      this.db.prepare('UPDATE model_providers SET credential_id=? WHERE id=?').run(credId, id);
      if (row.credential_id) this.db.prepare('DELETE FROM credentials WHERE id=?').run(row.credential_id);
    }
    if (p.name) this.db.prepare('UPDATE model_providers SET name=? WHERE id=?').run(p.name, id);
    if (p.baseUrl) this.db.prepare('UPDATE model_providers SET base_url=? WHERE id=?').run(p.baseUrl.replace(/\/+$/, ''), id);
    this.audit.log('user', 'provider.update', id, { name: p.name, baseUrl: p.baseUrl, credentialReplaced: !!p.apiKey });
    return this.get(id)!;
  }
  removeCredential(id: string) {
    const row = this.db.prepare('SELECT credential_id FROM model_providers WHERE id=?').get(id) as { credential_id: string | null } | undefined;
    if (!row) throw new FoundryError('missing_input', 'Provider not found');
    if (row.credential_id) { this.db.prepare('UPDATE model_providers SET credential_id=NULL WHERE id=?').run(id); this.db.prepare('DELETE FROM credentials WHERE id=?').run(row.credential_id); }
    this.audit.log('user', 'provider.credential_removed', id);
  }
  remove(id: string) {
    const row = this.db.prepare('SELECT credential_id FROM model_providers WHERE id=?').get(id) as { credential_id: string | null } | undefined;
    if (!row) return;
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM model_providers WHERE id=?').run(id); // cascades model_configs
      if (row.credential_id) this.db.prepare('DELETE FROM credentials WHERE id=?').run(row.credential_id);
    })();
    this.audit.log('user', 'provider.remove', id);
  }
  private storeCredential(key: string): string {
    const id = newId('cred'); const enc = this.box.encrypt(key.trim());
    this.db.prepare('INSERT INTO credentials (id,ciphertext,iv,tag,hint,created_at) VALUES (?,?,?,?,?,?)').run(id, enc.ciphertext, enc.iv, enc.tag, keyHint(key.trim()), nowIso());
    return id;
  }
  /** Decrypted connection details — only ever used server-side, immediately before an outbound call. */
  connection(providerId: string): Connection {
    const r = this.db.prepare('SELECT * FROM model_providers WHERE id=?').get(providerId) as ProviderRow | undefined;
    if (!r) throw new FoundryError('no_model', 'Provider no longer exists');
    let apiKey: string | null = null;
    if (r.credential_id) {
      const c = this.db.prepare('SELECT ciphertext,iv,tag FROM credentials WHERE id=?').get(r.credential_id) as { ciphertext: string; iv: string; tag: string };
      try { apiKey = this.box.decrypt(c); } catch { throw new FoundryError('auth', 'Stored credential could not be decrypted (master key changed?). Re-enter the API key.'); }
    } else apiKey = this.envKeyFor(r.kind);
    const preset = presetFor(r.kind);
    if (preset?.needsKey && !apiKey) throw new FoundryError('auth', `No API key configured for provider "${r.name}". Add one in Settings → Models.`);
    return { baseUrl: r.base_url, apiKey, kind: r.kind };
  }

  /* ── model configs ── */
  private mcToDto(r: Record<string, any>): ModelConfigDto {
    const def = this.db.prepare("SELECT value FROM settings WHERE key='app'").get() as { value: string } | undefined;
    let isDefault = false; try { isDefault = def ? JSON.parse(def.value).defaultModelConfigId === r.id : false; } catch { /* ignore */ }
    return { id: r.id, providerId: r.provider_id, model: r.model, label: r.label, temperature: r.temperature, maxTokens: r.max_tokens, inputPricePerM: r.input_price_per_m, outputPricePerM: r.output_price_per_m, contextWindow: r.context_window, isDefault, createdAt: r.created_at };
  }
  listModelConfigs(): ModelConfigDto[] { return (this.db.prepare('SELECT * FROM model_configs ORDER BY created_at').all() as Record<string, any>[]).map((r) => this.mcToDto(r)); }
  getModelConfig(id: string): (ModelConfigDto & { kind: string; providerName: string }) | null {
    const r = this.db.prepare('SELECT m.*, p.kind AS kind, p.name AS provider_name FROM model_configs m JOIN model_providers p ON p.id=m.provider_id WHERE m.id=?').get(id) as Record<string, any> | undefined;
    return r ? { ...this.mcToDto(r), kind: r.kind, providerName: r.provider_name } : null;
  }
  createModelConfig(i: { providerId: string; model: string; label?: string; temperature?: number | null; maxTokens?: number | null; inputPricePerM?: number | null; outputPricePerM?: number | null; contextWindow?: number | null }): ModelConfigDto {
    if (!this.get(i.providerId)) throw new FoundryError('missing_input', 'Provider not found');
    const id = newId('mdl');
    this.db.prepare('INSERT INTO model_configs (id,provider_id,model,label,temperature,max_tokens,input_price_per_m,output_price_per_m,context_window,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.providerId, i.model, i.label || i.model, i.temperature ?? null, i.maxTokens ?? null, i.inputPricePerM ?? null, i.outputPricePerM ?? null, i.contextWindow ?? null, nowIso());
    this.audit.log('user', 'model.create', id, { model: i.model });
    return this.mcToDto(this.db.prepare('SELECT * FROM model_configs WHERE id=?').get(id) as Record<string, any>);
  }
  updateModelConfig(id: string, p: Partial<{ model: string; label: string; temperature: number | null; maxTokens: number | null; inputPricePerM: number | null; outputPricePerM: number | null; contextWindow: number | null }>): ModelConfigDto {
    const map: Record<string, string> = { model: 'model', label: 'label', temperature: 'temperature', maxTokens: 'max_tokens', inputPricePerM: 'input_price_per_m', outputPricePerM: 'output_price_per_m', contextWindow: 'context_window' };
    for (const [k, v] of Object.entries(p)) if (v !== undefined && map[k]) this.db.prepare(`UPDATE model_configs SET ${map[k]}=? WHERE id=?`).run(v, id);
    const r = this.db.prepare('SELECT * FROM model_configs WHERE id=?').get(id) as Record<string, any> | undefined;
    if (!r) throw new FoundryError('missing_input', 'Model not found');
    return this.mcToDto(r);
  }
  removeModelConfig(id: string) { this.db.prepare('DELETE FROM model_configs WHERE id=?').run(id); this.audit.log('user', 'model.remove', id); }

  /** Test connectivity with a tiny real completion. Never throws — returns a report the UI can show. */
  async test(providerId: string, model?: string): Promise<{ ok: boolean; models?: string[]; latencyMs?: number; error?: string; kind?: string; sample?: string }> {
    const t0 = Date.now();
    try {
      const conn = this.connection(providerId);
      const adapter = this.adapterFor(conn.kind);
      let models: string[] | undefined;
      try { models = await adapter.listModels(conn); } catch (e) { if (!model) throw e; }
      if (model) {
        const r = await adapter.chat({ model, messages: [{ role: 'user', content: 'Reply with the single word: OK' }], maxTokens: 64, temperature: 0, timeoutMs: 45_000 }, conn);
        return { ok: true, models, latencyMs: Date.now() - t0, sample: r.text.slice(0, 80) };
      }
      return { ok: true, models, latencyMs: Date.now() - t0 };
    } catch (e) {
      const fe = e instanceof FoundryError ? e : new FoundryError('unknown', (e as Error).message);
      return { ok: false, error: redact(fe.message), kind: fe.kind, latencyMs: Date.now() - t0 };
    }
  }
  async listModels(providerId: string): Promise<string[]> { const conn = this.connection(providerId); return this.adapterFor(conn.kind).listModels(conn); }

  /** Create provider rows for any preset whose API key is present in the environment (no model is chosen automatically). */
  seedFromEnv() {
    const existing = new Set(this.list().map((p) => p.kind));
    for (const p of PRESETS) if (p.envVar && !existing.has(p.kind) && this.envKeyFor(p.kind)) this.create({ kind: p.kind, name: p.label });
  }
  hasAnyModel(): boolean { return (this.db.prepare('SELECT COUNT(*) AS n FROM model_configs').get() as { n: number }).n > 0; }
}
