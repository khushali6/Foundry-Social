import type { MemoryDto, MemoryKind, MemoryScope } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import { newId, nowIso } from '../util/ids.js';
import { FoundryError } from '../errors.js';

const STOP = new Set('the a an and or of to in on for with is are was were be been it this that as at by from your you we our they their i me my not no do does did will would can could should have has had'.split(' '));
export function ftsQuery(text: string): string | null {
  const toks = [...new Set(text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((t) => t.length > 2 && !STOP.has(t)))].slice(0, 24);
  return toks.length ? toks.map((t) => `"${t}"*`).join(' OR ') : null;
}
const toDto = (r: Record<string, any>): MemoryDto => ({ brandId: r.brand_id ?? null, trust: r.trust ?? 'trusted', id: r.id, scope: r.scope, agentId: r.agent_id, kind: r.kind, content: r.content, source: r.source, sourceRef: r.source_ref, importance: r.importance, createdAt: r.created_at, updatedAt: r.updated_at, expiresAt: r.expires_at, lastAccessedAt: r.last_accessed_at });

export class MemoryService {
  constructor(private db: DB, private bus: EventBus) {}
  add(i: { scope: MemoryScope; agentId?: string | null; kind?: MemoryKind; content: string; source?: string | null; sourceRef?: string | null; importance?: number; retentionDays?: number | null; trust?: 'trusted' | 'unverified'; brandId?: string | null }): MemoryDto {
    const content = i.content.trim(); const brandId = i.brandId ?? null;
    if (!content) throw new FoundryError('missing_input', 'Memory content is empty');
    if (i.scope === 'agent' && !i.agentId) throw new FoundryError('missing_input', 'Agent memory needs an agentId');
    const agentId = i.scope === 'agent' ? i.agentId! : null;
    const dup = this.db.prepare('SELECT * FROM memory_records WHERE scope=? AND COALESCE(agent_id,\'\')=? AND COALESCE(brand_id,\'\')=? AND content=?').get(i.scope, agentId ?? '', brandId ?? '', content) as Record<string, any> | undefined;
    if (dup) { this.db.prepare('UPDATE memory_records SET updated_at=?, importance=MAX(importance,?) WHERE id=?').run(nowIso(), i.importance ?? 0.5, dup.id); return toDto({ ...dup, updated_at: nowIso() }); }
    const id = newId('mem'); const now = nowIso();
    const exp = i.retentionDays ? new Date(Date.now() + i.retentionDays * 86400_000).toISOString() : null;
    this.db.prepare('INSERT INTO memory_records (id,scope,agent_id,kind,content,source,source_ref,importance,created_at,updated_at,expires_at,trust,brand_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, i.scope, agentId, i.kind ?? 'note', content, i.source ?? null, i.sourceRef ?? null, i.importance ?? 0.5, now, now, exp, i.trust ?? 'trusted', brandId);
    this.bus.emit({ type: 'memory.changed', agentId, payload: { op: 'added', id, scope: i.scope, kind: i.kind ?? 'note', brandId } });
    return this.get(id)!;
  }
  get(id: string): MemoryDto | null { const r = this.db.prepare('SELECT * FROM memory_records WHERE id=?').get(id) as Record<string, any> | undefined; return r ? toDto(r) : null; }
  list(f: { scope?: MemoryScope; agentId?: string; kind?: string; q?: string; limit?: number; brandId?: string | null } = {}): MemoryDto[] {
    const where = ['(expires_at IS NULL OR expires_at > ?)']; const args: unknown[] = [nowIso()];
    if (f.scope) { where.push('scope=?'); args.push(f.scope); }
    if (f.agentId) { where.push('agent_id=?'); args.push(f.agentId); }
    if (f.kind) { where.push('kind=?'); args.push(f.kind); }
    if (f.brandId !== undefined) { if (f.brandId === null) where.push('brand_id IS NULL'); else { where.push('brand_id=?'); args.push(f.brandId); } }
    if (f.q) { const q = ftsQuery(f.q); if (q) { where.push('rowid IN (SELECT rowid FROM memory_fts WHERE memory_fts MATCH ?)'); args.push(q); } }
    return (this.db.prepare(`SELECT * FROM memory_records WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`).all(...args, f.limit ?? 300) as Record<string, any>[]).map(toDto);
  }
  update(id: string, p: { content?: string; importance?: number; kind?: MemoryKind; retentionDays?: number | null; trust?: 'trusted' | 'unverified' }): MemoryDto {
    if (!this.get(id)) throw new FoundryError('missing_input', 'Memory not found');
    if (p.content !== undefined) this.db.prepare('UPDATE memory_records SET content=?, source=?, updated_at=? WHERE id=?').run(p.content.trim(), 'user-correction', nowIso(), id);
    if (p.importance !== undefined) this.db.prepare('UPDATE memory_records SET importance=?, updated_at=? WHERE id=?').run(p.importance, nowIso(), id);
    if (p.kind !== undefined) this.db.prepare('UPDATE memory_records SET kind=?, updated_at=? WHERE id=?').run(p.kind, nowIso(), id);
    if (p.trust !== undefined) this.db.prepare('UPDATE memory_records SET trust=?, updated_at=? WHERE id=?').run(p.trust, nowIso(), id);
    if (p.retentionDays !== undefined) this.db.prepare('UPDATE memory_records SET expires_at=? WHERE id=?').run(p.retentionDays ? new Date(Date.now() + p.retentionDays * 86400_000).toISOString() : null, id);
    this.bus.emit({ type: 'memory.changed', payload: { op: 'updated', id } });
    return this.get(id)!;
  }
  remove(id: string) { this.db.prepare('DELETE FROM memory_records WHERE id=?').run(id); this.bus.emit({ type: 'memory.changed', payload: { op: 'deleted', id } }); }
  /** Delete expired records, and optionally anything older than the global retention window (high-importance records are kept). */
  prune(retentionDays: number | null): number {
    let n = this.db.prepare('DELETE FROM memory_records WHERE expires_at IS NOT NULL AND expires_at <= ?').run(nowIso()).changes;
    if (retentionDays) n += this.db.prepare('DELETE FROM memory_records WHERE expires_at IS NULL AND importance < 0.8 AND updated_at < ?').run(new Date(Date.now() - retentionDays * 86400_000).toISOString()).changes;
    if (n) this.bus.emit({ type: 'memory.changed', payload: { op: 'pruned', count: n } });
    return n;
  }
  /** Relevance retrieval: FTS5 bm25 blended with importance and recency. Never dumps the whole store into a prompt. */
  /**
   * Brand isolation: with a brandId, only that brand's memories plus workspace-wide ones (no brand) are eligible; without one,
   * only workspace-wide memories are. Another brand's memories are never retrievable.
   */
  retrieve(o: { agentId: string; query: string; limit?: number; brandId?: string | null }): MemoryDto[] {
    const brand = o.brandId ?? '';
    const limit = o.limit ?? 6; const q = ftsQuery(o.query);
    let rows: (Record<string, any> & { score: number })[] = [];
    if (q) {
      const raw = this.db.prepare(`SELECT m.*, bm25(memory_fts) AS bm FROM memory_fts JOIN memory_records m ON m.rowid = memory_fts.rowid
        WHERE memory_fts MATCH ? AND (m.scope='shared' OR m.agent_id=?) AND COALESCE(m.brand_id,'') IN ('', ?) AND (m.expires_at IS NULL OR m.expires_at > ?) ORDER BY bm LIMIT 40`).all(q, o.agentId, brand, nowIso()) as (Record<string, any> & { bm: number })[];
      rows = raw.map((r) => {
        const ageDays = (Date.now() - Date.parse(r.updated_at)) / 86400_000;
        const rel = 1 / (1 + Math.exp(r.bm)); // bm25 is negative-better → map to (0,1)
        return { ...r, score: rel * 0.6 + r.importance * 0.25 + Math.exp(-ageDays / 30) * 0.1 + (r.scope === 'agent' ? 0.05 : 0) - (r.trust === 'unverified' ? 0.12 : 0) };
      });
    }
    // Always surface a few high-importance standing items (preferences / decisions) even without lexical overlap.
    const standing = this.db.prepare(`SELECT * FROM memory_records WHERE (scope='shared' OR agent_id=?) AND COALESCE(brand_id,'') IN ('', ?) AND trust='trusted' AND kind IN ('preference','decision') AND importance>=0.7 AND (expires_at IS NULL OR expires_at > ?) ORDER BY importance DESC, updated_at DESC LIMIT 2`).all(o.agentId, brand, nowIso()) as Record<string, any>[];
    for (const s of standing) if (!rows.find((r) => r.id === s.id)) rows.push({ ...s, score: 0.3 + s.importance * 0.2 });
    rows.sort((a, b) => b.score - a.score);
    const top = rows.slice(0, limit);
    const touch = this.db.prepare('UPDATE memory_records SET last_accessed_at=?, access_count=access_count+1 WHERE id=?');
    for (const r of top) touch.run(nowIso(), r.id);
    return top.map(toDto);
  }
  summary(agentId: string): { total: number; byKind: Record<string, number>; latest: MemoryDto[] } {
    const byKind: Record<string, number> = {};
    for (const r of this.db.prepare('SELECT kind, COUNT(*) n FROM memory_records WHERE agent_id=? GROUP BY kind').all(agentId) as { kind: string; n: number }[]) byKind[r.kind] = r.n;
    return { total: Object.values(byKind).reduce((a, b) => a + b, 0), byKind, latest: this.list({ agentId, limit: 5 }) };
  }
}
