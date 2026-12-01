import type { KgEdgeDto, KgNodeDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import { normKey } from './text.js';

export const NODE_TYPES = ['brand', 'product', 'competitor', 'audience', 'theme', 'platform', 'account', 'content', 'format', 'trend', 'claim', 'value', 'campaign', 'concept', 'insight', 'source'] as const;

/**
 * Brand knowledge graph on SQLite (nodes, edges, history, FTS5). Every edge carries the fact ids that support it, a confidence,
 * the method that created it and a status; corrections never delete history. The class is the storage abstraction: a graph database
 * can replace it later behind the same methods.
 */
export class KnowledgeGraph {
  constructor(private db: DB) {}
  private ndto(r: Record<string, any>): KgNodeDto { return { id: r.id, type: r.type, label: r.label, props: safeJson(r.props, {}), confidence: r.confidence, degree: r.degree ?? undefined }; }
  private edto(r: Record<string, any>): KgEdgeDto { return { id: r.id, src: r.src, dst: r.dst, relation: r.relation, confidence: r.confidence, method: r.method, status: r.status, evidence: safeJson(r.evidence, []), note: r.note, createdAt: r.created_at, updatedAt: r.updated_at }; }
  private hist(brandId: string, kind: string, id: string, action: string, before: unknown, after: unknown, actor: string, reason?: string | null) {
    this.db.prepare('INSERT INTO kg_history (id,brand_id,entity_kind,entity_id,action,before,after,actor,reason,ts) VALUES (?,?,?,?,?,?,?,?,?,?)').run(newId('kgh'), brandId, kind, id, action, before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after), actor, reason ?? null, nowIso());
  }

  upsertNode(brandId: string, type: string, label: string, props: Record<string, unknown> = {}, confidence = 0.6, actor = 'system'): KgNodeDto {
    const n = normKey(label).slice(0, 160); if (!n) throw new FoundryError('bad_request', 'Node label is empty');
    const ex = this.db.prepare('SELECT * FROM kg_nodes WHERE brand_id=? AND type=? AND norm=?').get(brandId, type, n) as Record<string, any> | undefined;
    if (ex) {
      const merged = { ...safeJson<Record<string, unknown>>(ex.props, {}), ...props }; const conf = Math.max(ex.confidence, confidence);
      if (JSON.stringify(merged) !== ex.props || conf !== ex.confidence) { this.db.prepare('UPDATE kg_nodes SET props=?, confidence=?, updated_at=? WHERE id=?').run(JSON.stringify(merged), conf, nowIso(), ex.id); }
      return this.node(ex.id)!;
    }
    const id = newId('kgn');
    this.db.prepare('INSERT INTO kg_nodes (id,brand_id,type,label,norm,props,confidence,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, brandId, type, label.slice(0, 200), n, JSON.stringify(props), confidence, nowIso(), nowIso());
    this.db.prepare('INSERT INTO kg_fts (node_id,brand_id,label,type) VALUES (?,?,?,?)').run(id, brandId, label, type);
    this.hist(brandId, 'node', id, 'create', undefined, { type, label }, actor);
    return this.node(id)!;
  }
  /** Brand-checked lookups for API use: an id from another brand reads as not found. */
  nodeOf(brandId: string, id: string): KgNodeDto | null { const r = this.db.prepare('SELECT * FROM kg_nodes WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; return r ? this.ndto(r) : null; }
  edgeOf(brandId: string, id: string): KgEdgeDto | null { const r = this.db.prepare('SELECT * FROM kg_edges WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; return r ? this.edto(r) : null; }
  node(id: string): KgNodeDto | null { const r = this.db.prepare('SELECT * FROM kg_nodes WHERE id=?').get(id) as Record<string, any> | undefined; return r ? this.ndto(r) : null; }

  /** Create or reinforce an edge. Evidence (fact ids) accumulates; confidence takes the max of independent assertions. */
  link(brandId: string, src: string, dst: string, relation: string, o: { confidence: number; method: string; evidence?: string[]; actor?: string; note?: string }): KgEdgeDto {
    if (src === dst) throw new FoundryError('bad_request', 'Self-loops are not allowed');
    for (const id of [src, dst]) { const r = this.db.prepare('SELECT brand_id FROM kg_nodes WHERE id=?').get(id) as { brand_id: string } | undefined; if (!r || r.brand_id !== brandId) throw new FoundryError('bad_request', 'Edge endpoints must belong to the same brand'); }
    const ex = this.db.prepare('SELECT * FROM kg_edges WHERE brand_id=? AND src=? AND dst=? AND relation=?').get(brandId, src, dst, relation) as Record<string, any> | undefined;
    if (ex) {
      if (ex.status !== 'active') return this.edto(ex); // a human correction wins over automatic re-assertion
      const ev = [...new Set([...safeJson<string[]>(ex.evidence, []), ...(o.evidence ?? [])])];
      this.db.prepare('UPDATE kg_edges SET evidence=?, confidence=?, updated_at=? WHERE id=?').run(JSON.stringify(ev), Math.max(ex.confidence, o.confidence), nowIso(), ex.id);
      return this.edge(ex.id)!;
    }
    const id = newId('kge');
    this.db.prepare('INSERT INTO kg_edges (id,brand_id,src,dst,relation,confidence,method,status,evidence,note,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, brandId, src, dst, relation, o.confidence, o.method, 'active', JSON.stringify(o.evidence ?? []), o.note ?? null, nowIso(), nowIso());
    this.hist(brandId, 'edge', id, 'create', undefined, { src, dst, relation, confidence: o.confidence, method: o.method }, o.actor ?? 'system');
    return this.edge(id)!;
  }
  edge(id: string): KgEdgeDto | null { const r = this.db.prepare('SELECT * FROM kg_edges WHERE id=?').get(id) as Record<string, any> | undefined; return r ? this.edto(r) : null; }

  /** Human correction of an edge: change confidence/relation, or reject it. History keeps the before/after and reason. */
  correct(brandId: string, edgeId: string, patch: { status?: 'active' | 'rejected' | 'corrected'; confidence?: number; relation?: string; note?: string }, reason: string, actor = 'user'): KgEdgeDto {
    const e = this.edgeOf(brandId, edgeId); if (!e) throw new FoundryError('missing_input', 'Edge not found');
    const next = { status: patch.status ?? (patch.relation || patch.confidence !== undefined ? 'corrected' : e.status), confidence: patch.confidence ?? e.confidence, relation: patch.relation ?? e.relation, note: patch.note ?? e.note };
    this.db.prepare('UPDATE kg_edges SET status=?, confidence=?, relation=?, note=?, updated_at=? WHERE id=?').run(next.status, next.confidence, next.relation, next.note, nowIso(), edgeId);
    this.hist(brandId, 'edge', edgeId, 'correct', { status: e.status, confidence: e.confidence, relation: e.relation }, next, actor, reason);
    return this.edge(edgeId)!;
  }
  /** Called when a fact is rejected: edges that relied only on it are marked corrected (confidence 0). */
  onFactRejected(brandId: string, factId: string, reason: string) {
    const rows = this.db.prepare("SELECT id, evidence FROM kg_edges WHERE brand_id=? AND status='active' AND evidence LIKE ?").all(brandId, `%${factId}%`) as { id: string; evidence: string }[];
    for (const r of rows) {
      const left = safeJson<string[]>(r.evidence, []).filter((x) => x !== factId);
      const stillGrounded = left.some((f) => (this.db.prepare("SELECT 1 FROM facts WHERE id=? AND status='grounded'").get(f)));
      this.db.prepare('UPDATE kg_edges SET evidence=?, updated_at=? WHERE id=?').run(JSON.stringify(left), nowIso(), r.id);
      if (!stillGrounded) this.correct(brandId, r.id, { status: 'corrected', confidence: 0, note: 'Supporting fact rejected' }, `Fact ${factId} rejected: ${reason}`, 'system');
    }
  }
  history(entityId: string) { return (this.db.prepare('SELECT * FROM kg_history WHERE entity_id=? ORDER BY ts').all(entityId) as Record<string, any>[]).map((r) => ({ id: r.id, action: r.action, before: safeJson(r.before, null), after: safeJson(r.after, null), actor: r.actor, reason: r.reason, ts: r.ts })); }

  graph(brandId: string, f: { types?: string[]; minConfidence?: number; includeInactive?: boolean; limit?: number } = {}): { nodes: KgNodeDto[]; edges: KgEdgeDto[] } {
    const edges = (this.db.prepare(`SELECT * FROM kg_edges WHERE brand_id=? ${f.includeInactive ? '' : "AND status!='rejected'"} AND confidence>=? ORDER BY confidence DESC LIMIT ?`).all(brandId, f.minConfidence ?? 0, f.limit ?? 2000) as Record<string, any>[]).map((r) => this.edto(r));
    let nodes = (this.db.prepare(`SELECT n.*, (SELECT COUNT(*) FROM kg_edges e WHERE (e.src=n.id OR e.dst=n.id) AND e.status!='rejected') degree FROM kg_nodes n WHERE n.brand_id=?`).all(brandId) as Record<string, any>[]).map((r) => this.ndto(r));
    if (f.types?.length) nodes = nodes.filter((n) => f.types!.includes(n.type));
    const ids = new Set(nodes.map((n) => n.id));
    return { nodes, edges: edges.filter((e) => ids.has(e.src) && ids.has(e.dst)) };
  }
  search(brandId: string, q: string, limit = 30): KgNodeDto[] {
    const m = q.replace(/["*^():]/g, ' ').trim().split(/\s+/).filter(Boolean).map((t) => `"${t}"*`).join(' '); if (!m) return [];
    return (this.db.prepare('SELECT n.* FROM kg_fts f JOIN kg_nodes n ON n.id=f.node_id WHERE kg_fts MATCH ? AND f.brand_id=? LIMIT ?').all(m, brandId, limit) as Record<string, any>[]).map((r) => this.ndto(r));
  }
  neighbors(brandId: string, nodeId: string, depth = 1): { nodes: KgNodeDto[]; edges: KgEdgeDto[] } {
    const seen = new Set([nodeId]); let frontier = [nodeId]; const edges = new Map<string, KgEdgeDto>();
    for (let d = 0; d < Math.min(depth, 3); d++) {
      const next: string[] = [];
      for (const id of frontier) for (const r of this.db.prepare("SELECT * FROM kg_edges WHERE brand_id=? AND status!='rejected' AND (src=? OR dst=?)").all(brandId, id, id) as Record<string, any>[]) {
        const e = this.edto(r); edges.set(e.id, e); for (const x of [e.src, e.dst]) if (!seen.has(x)) { seen.add(x); next.push(x); }
      }
      frontier = next;
    }
    return { nodes: [...seen].map((id) => this.node(id)!).filter(Boolean), edges: [...edges.values()] };
  }
  /** Shortest path (undirected BFS over active edges). */
  path(brandId: string, from: string, to: string, maxDepth = 6): { nodes: KgNodeDto[]; edges: KgEdgeDto[] } | null {
    const all = (this.db.prepare("SELECT * FROM kg_edges WHERE brand_id=? AND status!='rejected'").all(brandId) as Record<string, any>[]).map((r) => this.edto(r));
    const adj = new Map<string, KgEdgeDto[]>(); for (const e of all) { for (const k of [e.src, e.dst]) { if (!adj.has(k)) adj.set(k, []); adj.get(k)!.push(e); } }
    const prev = new Map<string, { node: string; edge: KgEdgeDto }>(); const q = [from]; const seen = new Set([from]); let depth = 0;
    while (q.length && depth <= maxDepth) {
      const size = q.length;
      for (let i = 0; i < size; i++) {
        const cur = q.shift()!; if (cur === to) { const nodes = [to]; const edges: KgEdgeDto[] = []; let c = to; while (prev.has(c)) { const p = prev.get(c)!; edges.unshift(p.edge); nodes.unshift(p.node); c = p.node; } return { nodes: nodes.map((id) => this.node(id)!), edges }; }
        for (const e of adj.get(cur) ?? []) { const nb = e.src === cur ? e.dst : e.src; if (!seen.has(nb)) { seen.add(nb); prev.set(nb, { node: cur, edge: e }); q.push(nb); } }
      }
      depth++;
    }
    return null;
  }
  stats(brandId: string) {
    const n = (this.db.prepare('SELECT COUNT(*) n FROM kg_nodes WHERE brand_id=?').get(brandId) as { n: number }).n;
    const e = (this.db.prepare("SELECT COUNT(*) n FROM kg_edges WHERE brand_id=? AND status!='rejected'").get(brandId) as { n: number }).n;
    return { nodes: n, edges: e };
  }
  purge(brandId: string) { this.db.prepare('DELETE FROM kg_fts WHERE brand_id=?').run(brandId); this.db.prepare('DELETE FROM kg_history WHERE brand_id=?').run(brandId); }
}
