import type { DB } from '../db/database.js';
import type { SettingsService } from '../services/settings.js';
import type { ProviderService } from '../services/providerService.js';
import { httpJson } from '../providers/http.js';
import { FoundryError } from '../errors.js';
import { nowIso } from '../util/ids.js';
import { sha256, tokens } from './text.js';

export const LOCAL_MODEL = 'local-hash-512';
const DIM = 512;
/** FNV-1a: stable token → bucket hashing for the built-in vectors. */
const fnv = (s: string) => {
  let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  // murmur3 finaliser: FNV's low bits are weak, and the bucket is taken from them
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0;
};
/**
 * Built-in vectors (no model, no network): hashed unigrams + bigrams with sublinear term frequency, signed hashing to reduce
 * collisions, L2-normalised. Good at "same words / phrases", weaker than real embeddings at synonyms — the UI says which is in use.
 */
export function localVector(text: string): Float32Array {
  const v = new Float32Array(DIM); const t = tokens(text); const grams = new Map<string, number>();
  for (let i = 0; i < t.length; i++) { grams.set(t[i], (grams.get(t[i]) ?? 0) + 1); if (i + 1 < t.length) grams.set(`${t[i]} ${t[i + 1]}`, (grams.get(`${t[i]} ${t[i + 1]}`) ?? 0) + 0.7); }
  for (const [g, n] of grams) { const h = fnv(g); v[h % DIM] += (h & 0x80000000 ? -1 : 1) * (1 + Math.log(n)) * (g.includes(' ') ? 0.8 : 1); }
  let norm = 0; for (const x of v) norm += x * x; norm = Math.sqrt(norm) || 1; for (let i = 0; i < DIM; i++) v[i] /= norm; return v;
}
export const cosine = (a: Float32Array, b: Float32Array) => { if (a.length !== b.length) return 0; let d = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return na && nb ? d / Math.sqrt(na * nb) : 0; };
const toBlob = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
const fromBlob = (b: Buffer) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

export type RefKind = 'fact' | 'node' | 'concept' | 'reference' | 'theme' | 'post';
export interface SearchHit { kind: RefKind; id: string; label: string; score: number }

/**
 * Semantic index over a brand's knowledge: facts, graph nodes, studio concepts, creative references, comment themes and posts.
 * Uses the embedding model chosen in Settings (any OpenAI-compatible /embeddings endpoint — OpenAI, Ollama, LM Studio… — or Gemini),
 * otherwise the built-in hashed vectors. Vectors are re-computed only when an item's text changes.
 */
export class SemanticIndex {
  constructor(private db: DB, private settings: SettingsService, private providers: ProviderService | null) {}
  model(): { id: string; label: string; remote: boolean } {
    const sel = this.settings.get().embeddingModel; if (!sel || !this.providers) return { id: LOCAL_MODEL, label: 'Built-in word vectors (local, free)', remote: false };
    const [cfgId, model] = sel.split('::'); const mc = this.providers.getModelConfig(cfgId);
    return mc ? { id: `${cfgId}::${model || mc.model}`, label: `${model || mc.model} via ${mc.providerName}`, remote: true } : { id: LOCAL_MODEL, label: 'Built-in word vectors (the chosen embedding model no longer exists)', remote: false };
  }
  async embed(texts: string[], signal?: AbortSignal): Promise<Float32Array[]> {
    const m = this.model(); if (!m.remote || !this.providers) return texts.map(localVector);
    const [cfgId, model] = m.id.split('::'); const mc = this.providers.getModelConfig(cfgId)!; const conn = this.providers.connection(mc.providerId); const secrets = conn.apiKey ? [conn.apiKey] : [];
    const out: Float32Array[] = [];
    for (let i = 0; i < texts.length; i += 64) {
      const batch = texts.slice(i, i + 64).map((t) => t.slice(0, 6000));
      if (conn.kind === 'gemini') {
        const r = await httpJson(`${conn.baseUrl.replace(/\/+$/, '')}/models/${encodeURIComponent(model)}:batchEmbedContents`, { method: 'POST', headers: { 'content-type': 'application/json', ...(conn.apiKey ? { 'x-goog-api-key': conn.apiKey } : {}) }, body: JSON.stringify({ requests: batch.map((t) => ({ model: `models/${model}`, content: { parts: [{ text: t }] } })) }), signal, timeoutMs: 60_000, secrets });
        for (const e of r.json?.embeddings ?? []) out.push(Float32Array.from(e.values ?? []));
      } else if (conn.kind === 'anthropic') throw new FoundryError('bad_request', 'Anthropic has no embeddings API — choose an OpenAI-compatible, Ollama or Gemini model for search, or use the built-in vectors.');
      else {
        const r = await httpJson(`${conn.baseUrl.replace(/\/+$/, '')}/embeddings`, { method: 'POST', headers: { 'content-type': 'application/json', ...(conn.apiKey ? { authorization: `Bearer ${conn.apiKey}` } : {}) }, body: JSON.stringify({ model, input: batch }), signal, timeoutMs: 60_000, secrets });
        for (const d of (r.json?.data ?? []).sort((a: { index: number }, b: { index: number }) => a.index - b.index)) out.push(Float32Array.from(d.embedding ?? []));
      }
    }
    if (out.length !== texts.length) throw new FoundryError('invalid_response', `The embedding model returned ${out.length} vectors for ${texts.length} texts`);
    return out;
  }
  private items(brandId: string): { kind: RefKind; id: string; label: string; text: string }[] {
    const q = <T>(sql: string) => this.db.prepare(sql).all(brandId) as T[];
    return [
      ...q<{ id: string; s: string }>("SELECT id, statement s FROM facts WHERE brand_id=? AND status='grounded' ORDER BY created_at DESC LIMIT 2000").map((r) => ({ kind: 'fact' as const, id: r.id, label: r.s.slice(0, 200), text: r.s })),
      ...q<{ id: string; t: string; l: string }>("SELECT id, type t, label l FROM kg_nodes WHERE brand_id=? LIMIT 2000").map((r) => ({ kind: 'node' as const, id: r.id, label: `${r.l} (${r.t})`, text: `${r.t}: ${r.l}` })),
      ...q<{ id: string; t: string; a: string; h: string }>("SELECT id, title t, angle a, hook h FROM creative_concepts WHERE brand_id=? AND status!='rejected' ORDER BY created_at DESC LIMIT 1000").map((r) => ({ kind: 'concept' as const, id: r.id, label: r.t, text: `${r.t}. ${r.a} ${r.h}` })),
      ...q<{ id: string; t: string; n: string; w: string }>('SELECT id, title t, note n, why w FROM creative_references WHERE brand_id=?').map((r) => ({ kind: 'reference' as const, id: r.id, label: r.t, text: `${r.t}. ${r.n} ${r.w}` })),
      ...q<{ id: string; t: string; e: string }>('SELECT id, theme t, examples e FROM comment_themes WHERE brand_id=?').map((r) => ({ kind: 'theme' as const, id: r.id, label: `Comment theme: ${r.t}`, text: `${r.t} ${r.e}` })),
      ...q<{ id: string; c: string }>("SELECT id, caption c FROM content_items WHERE brand_id=? AND caption IS NOT NULL AND caption!='' ORDER BY published_at DESC LIMIT 1000").map((r) => ({ kind: 'post' as const, id: r.id, label: r.c.slice(0, 160), text: r.c })),
    ];
  }
  /** Bring the brand's vectors up to date. Returns how many were (re)computed and removed. */
  async reindex(brandId: string, signal?: AbortSignal): Promise<{ model: string; indexed: number; updated: number; removed: number }> {
    const m = this.model(); const items = this.items(brandId);
    const have = new Map((this.db.prepare('SELECT ref_kind, ref_id, text_hash, model FROM embeddings WHERE brand_id=?').all(brandId) as { ref_kind: string; ref_id: string; text_hash: string; model: string }[]).map((r) => [`${r.ref_kind}:${r.ref_id}`, r]));
    const todo = items.filter((it) => { const h = have.get(`${it.kind}:${it.id}`); return !h || h.model !== m.id || h.text_hash !== sha256(it.text).slice(0, 24); });
    const vecs = todo.length ? await this.embed(todo.map((t) => t.text), signal) : [];
    const up = this.db.prepare('INSERT INTO embeddings (brand_id,ref_kind,ref_id,model,dim,vector,text_hash,label,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(brand_id,ref_kind,ref_id) DO UPDATE SET model=excluded.model, dim=excluded.dim, vector=excluded.vector, text_hash=excluded.text_hash, label=excluded.label, updated_at=excluded.updated_at');
    const live = new Set(items.map((i) => `${i.kind}:${i.id}`)); let removed = 0;
    this.db.transaction(() => {
      todo.forEach((t, i) => up.run(brandId, t.kind, t.id, m.id, vecs[i].length, toBlob(vecs[i]), sha256(t.text).slice(0, 24), t.label, nowIso()));
      for (const k of have.keys()) if (!live.has(k)) { const [kind, ...id] = k.split(':'); removed += this.db.prepare('DELETE FROM embeddings WHERE brand_id=? AND ref_kind=? AND ref_id=?').run(brandId, kind, id.join(':')).changes; }
    })();
    return { model: m.label, indexed: items.length, updated: todo.length, removed };
  }
  async search(brandId: string, query: string, o: { k?: number; kinds?: RefKind[]; signal?: AbortSignal } = {}): Promise<{ model: string; hits: SearchHit[] }> {
    if (!query.trim()) return { model: this.model().label, hits: [] };
    await this.reindex(brandId, o.signal);
    const m = this.model(); const [qv] = await this.embed([query], o.signal);
    const rows = this.db.prepare('SELECT ref_kind, ref_id, vector, label FROM embeddings WHERE brand_id=? AND model=?').all(brandId, m.id) as { ref_kind: RefKind; ref_id: string; vector: Buffer; label: string }[];
    const hits = rows.filter((r) => !o.kinds?.length || o.kinds.includes(r.ref_kind)).map((r) => ({ kind: r.ref_kind, id: r.ref_id, label: r.label, score: +cosine(qv, fromBlob(r.vector)).toFixed(4) }))
      .filter((h) => h.score > 0.05).sort((a, b) => b.score - a.score).slice(0, o.k ?? 12);
    return { model: m.label, hits };
  }
  /** Synchronous similarity with the built-in vectors (used to rank evidence inside a job without network calls). */
  static similarity(a: string, b: string) { return cosine(localVector(a), localVector(b)); }
}
