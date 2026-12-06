import type { KgEdgeDto, KgEdgeKind, KgNodeDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import { normKey } from './text.js';

/** Typed, directed relations: [relation, allowed source types, allowed target types]. Unknown relations are allowed but must stay directed. */
export const RELATIONS: Record<string, [string[], string[]]> = {
  offers: [['brand', 'competitor'], ['product']], competes_with: [['brand'], ['competitor']], in_category: [['brand'], ['theme']], related_trend: [['theme'], ['trend']],
  stands_for: [['brand'], ['value']], owns_account: [['brand'], ['account']], links_to_account: [['brand'], ['account']], on_platform: [['account', 'content'], ['platform']],
  serves: [['brand', 'product', 'campaign'], ['audience']], discusses: [['audience'], ['theme']], objects_to: [['audience'], ['theme']], insight: [['audience', 'brand'], ['insight']],
  uses_format: [['brand'], ['format']], claims: [['brand'], ['claim']], opportunity: [['brand'], ['insight']], runs_campaign: [['brand'], ['campaign']],
  performs_with: [['brand'], ['format']], underperforms_with: [['brand'], ['format']], engages: [['brand'], ['audience']],
  features: [['campaign', 'content', 'concept'], ['product']], targets: [['campaign', 'concept', 'content'], ['audience', 'platform']], part_of: [['concept', 'content'], ['campaign']], rides_trend: [['concept', 'content', 'campaign'], ['trend']],
};

/** Canonical key for product names so "The Glow Serum", "Glow Serum 30ml" and "glow-serum" are one node. */
export function canonicalLabel(type: string, label: string): string {
  let n = normKey(label.replace(/[-_/]+/g, ' '));
  if (type === 'product' || type === 'competitor' || type === 'brand') {
    n = n.replace(/^(the|a|an)\s+/, '').replace(/\b\d+(?:[.,]\d+)?\s?(ml|l|g|kg|mg|oz|fl oz|lb|ct|pcs?|pack|count|x)\b/g, '').replace(/\b(pack of \d+|\d+ pack)\b/g, '');
    if (type !== 'product') n = n.replace(/\b(inc|ltd|llc|co|gmbh|plc)\b/g, '');
    n = n.replace(/\s+/g, ' ').trim();
  }
  return n.slice(0, 160);
}
export function edgeKindFor(method: string): KgEdgeKind {
  if (method === 'user_profile' || method === 'user' || method === 'human_approval') return 'stated';
  if (method === 'structural') return 'structural';
  if (/hypothesis|opportunity|interpretation|inferred/.test(method)) return 'hypothesis';
  return 'fact';
}
export interface LinkOpts { confidence: number; method: string; evidence?: string[]; actor?: string; note?: string; kind?: KgEdgeKind; runId?: string | null; stage?: string | null }

export const NODE_TYPES = ['brand', 'product', 'competitor', 'audience', 'theme', 'platform', 'account', 'content', 'format', 'trend', 'claim', 'value', 'campaign', 'concept', 'insight', 'source'] as const;

/**
 * Brand knowledge graph on SQLite (nodes, edges, history, FTS5). Every edge carries the fact ids that support it, a confidence,
 * the method that created it and a status; corrections never delete history. The class is the storage abstraction: a graph database
 * can replace it later behind the same methods.
 */
export class KnowledgeGraph {
  constructor(private db: DB) {}
  private ndto(r: Record<string, any>): KgNodeDto { return { id: r.id, type: r.type, label: r.label, props: safeJson(r.props, {}), confidence: r.confidence, degree: r.degree ?? undefined, aliases: safeJson(r.aliases, []), lastSeen: r.last_seen ?? null }; }
  private edto(r: Record<string, any>): KgEdgeDto { return { id: r.id, src: r.src, dst: r.dst, relation: r.relation, confidence: r.confidence, method: r.method, status: r.status, evidence: safeJson(r.evidence, []), note: r.note, createdAt: r.created_at, updatedAt: r.updated_at, kind: r.kind ?? edgeKindFor(r.method), runId: r.run_id ?? null, stage: r.stage ?? null, firstSeen: r.first_seen ?? r.created_at, lastSeen: r.last_seen ?? r.updated_at }; }
  private hist(brandId: string, kind: string, id: string, action: string, before: unknown, after: unknown, actor: string, reason?: string | null) {
    this.db.prepare('INSERT INTO kg_history (id,brand_id,entity_kind,entity_id,action,before,after,actor,reason,ts) VALUES (?,?,?,?,?,?,?,?,?,?)').run(newId('kgh'), brandId, kind, id, action, before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after), actor, reason ?? null, nowIso());
  }

  upsertNode(brandId: string, type: string, label: string, props: Record<string, unknown> = {}, confidence = 0.6, actor = 'system'): KgNodeDto {
    const n = canonicalLabel(type, label); if (!n) throw new FoundryError('bad_request', 'Node label is empty');
    const ex = this.db.prepare('SELECT * FROM kg_nodes WHERE brand_id=? AND type=? AND norm=?').get(brandId, type, n) as Record<string, any> | undefined;
    if (ex) {
      // Same entity under another surface form: keep the first label, remember the alias. Ids never change once created.
      const merged = { ...safeJson<Record<string, unknown>>(ex.props, {}), ...props }; const conf = Math.max(ex.confidence, confidence);
      const aliases = safeJson<string[]>(ex.aliases, []); const lbl = label.trim().slice(0, 200);
      const nextAliases = lbl && lbl !== ex.label && !aliases.includes(lbl) ? [...aliases, lbl].slice(-12) : aliases;
      this.db.prepare('UPDATE kg_nodes SET props=?, confidence=?, aliases=?, last_seen=?, updated_at=? WHERE id=?').run(JSON.stringify(merged), conf, JSON.stringify(nextAliases), nowIso(), JSON.stringify(merged) !== ex.props || conf !== ex.confidence || nextAliases !== aliases ? nowIso() : ex.updated_at, ex.id);
      return this.node(ex.id)!;
    }
    const id = newId('kgn');
    this.db.prepare('INSERT INTO kg_nodes (id,brand_id,type,label,norm,props,confidence,created_at,updated_at,last_seen) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, brandId, type, label.slice(0, 200), n, JSON.stringify(props), confidence, nowIso(), nowIso(), nowIso());
    this.db.prepare('INSERT INTO kg_fts (node_id,brand_id,label,type) VALUES (?,?,?,?)').run(id, brandId, label, type);
    this.hist(brandId, 'node', id, 'create', undefined, { type, label }, actor);
    return this.node(id)!;
  }
  /** Brand-checked lookups for API use: an id from another brand reads as not found. */
  nodeOf(brandId: string, id: string): KgNodeDto | null { const r = this.db.prepare('SELECT * FROM kg_nodes WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; return r ? this.ndto(r) : null; }
  edgeOf(brandId: string, id: string): KgEdgeDto | null { const r = this.db.prepare('SELECT * FROM kg_edges WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; return r ? this.edto(r) : null; }
  node(id: string): KgNodeDto | null { const r = this.db.prepare('SELECT * FROM kg_nodes WHERE id=?').get(id) as Record<string, any> | undefined; return r ? this.ndto(r) : null; }

  /** Create or reinforce an edge. Evidence (fact ids) accumulates; confidence takes the max of independent assertions. */
  link(brandId: string, src: string, dst: string, relation: string, o: LinkOpts): KgEdgeDto {
    if (src === dst) throw new FoundryError('bad_request', 'Self-loops are not allowed');
    const types: string[] = [];
    for (const id of [src, dst]) { const r = this.db.prepare('SELECT brand_id, type FROM kg_nodes WHERE id=?').get(id) as { brand_id: string; type: string } | undefined; if (!r || r.brand_id !== brandId) throw new FoundryError('bad_request', 'Edge endpoints must belong to the same brand'); types.push(r.type); }
    const rule = RELATIONS[relation];
    if (rule && (!rule[0].includes(types[0]) || !rule[1].includes(types[1]))) throw new FoundryError('bad_request', `Relation "${relation}" goes from ${rule[0].join('/')} to ${rule[1].join('/')}, not ${types[0]} → ${types[1]}`);
    const kind = o.kind ?? edgeKindFor(o.method);
    if (kind === 'fact' && !(o.evidence?.length) && !['zernio_authorized', 'website_link', 'content_ingestion', 'research_confirmed'].includes(o.method)) {
      // A "fact" with no supporting fact id is really an inference: label it honestly.
      o = { ...o, kind: 'hypothesis' };
    }
    const k = o.kind ?? kind; const now = nowIso();
    const ex = this.db.prepare('SELECT * FROM kg_edges WHERE brand_id=? AND src=? AND dst=? AND relation=?').get(brandId, src, dst, relation) as Record<string, any> | undefined;
    if (ex) {
      if (ex.status === 'rejected' || ex.status === 'corrected') return this.edto(ex); // a human correction wins over automatic re-assertion
      const ev = [...new Set([...safeJson<string[]>(ex.evidence, []), ...(o.evidence ?? [])])];
      // Re-seen: refresh provenance; a stale edge supported again becomes active; a fact never downgrades to a hypothesis.
      const nextKind = ex.kind === 'fact' || ex.kind === 'stated' ? ex.kind : k;
      this.db.prepare('UPDATE kg_edges SET evidence=?, confidence=?, kind=?, status=\'active\', run_id=COALESCE(?, run_id), stage=COALESCE(?, stage), last_seen=?, updated_at=? WHERE id=?').run(JSON.stringify(ev), Math.max(ex.status === 'stale' ? 0 : ex.confidence, o.confidence), nextKind, o.runId ?? null, o.stage ?? null, now, now, ex.id);
      this.addEvidence(ex.id, brandId, o.evidence);
      if (ex.status === 'stale') this.hist(brandId, 'edge', ex.id, 'reactivate', { status: 'stale' }, { status: 'active' }, o.actor ?? 'system', 'Supported again by a later run');
      return this.edge(ex.id)!;
    }
    const id = newId('kge');
    this.db.prepare('INSERT INTO kg_edges (id,brand_id,src,dst,relation,confidence,method,status,evidence,note,created_at,updated_at,kind,run_id,stage,first_seen,last_seen) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, brandId, src, dst, relation, o.confidence, o.method, 'active', JSON.stringify(o.evidence ?? []), o.note ?? null, now, now, k, o.runId ?? null, o.stage ?? null, now, now);
    this.addEvidence(id, brandId, o.evidence);
    this.hist(brandId, 'edge', id, 'create', undefined, { src, dst, relation, confidence: o.confidence, method: o.method, kind: k }, o.actor ?? 'system');
    return this.edge(id)!;
  }
  private addEvidence(edgeId: string, brandId: string, facts?: string[]) { for (const f of facts ?? []) this.db.prepare('INSERT OR IGNORE INTO kg_edge_evidence (edge_id,fact_id,brand_id) VALUES (?,?,?)').run(edgeId, f, brandId); }

  /**
   * Mirror the owner's brand profile into the graph: the brand, its products, values, category, stated audience and
   * competitors. These are "stated" edges (the owner said so), never presented as researched facts. Runs on every profile
   * save; an item removed from the profile has its profile edge marked stale (history kept), and edges a person corrected
   * are left alone. Research later adds evidence to the same nodes.
   */
  syncProfile(b: { id: string; name: string; domain?: string | null; category?: string | null; industry?: string | null; products?: string[]; values?: string | null; audience?: string | null; competitors?: string[] }): { nodes: number; edges: number } {
    const P: LinkOpts = { confidence: 0.9, method: 'user_profile', stage: 'brand_profile', actor: 'owner' };
    const bn = this.upsertNode(b.id, 'brand', b.name, { domain: b.domain ?? null, category: b.category ?? null, industry: b.industry ?? null }, 1);
    const keep = new Set<string>(); const link = (type: string, label: string, rel: string, props: Record<string, unknown> = {}) => {
      const l = label.trim(); if (l.length < 2) return; const n = this.upsertNode(b.id, type, l.slice(0, 120), props, 0.9); keep.add(this.link(b.id, bn.id, n.id, rel, P).id);
    };
    for (const p of b.products ?? []) link('product', p, 'offers', { stated: true });
    for (const v of (b.values ?? '').split(/[,;\n]/).slice(0, 8)) link('value', v, 'stands_for');
    if (b.category) link('theme', b.category, 'in_category', { category: true });
    if (b.audience) { const short = b.audience.split(/[.;\n]/)[0].trim(); link('audience', short.length > 80 ? `${short.slice(0, 77)}…` : short, 'serves', { description: b.audience.slice(0, 600), stated: true }); }
    for (const c of b.competitors ?? []) link('competitor', c, 'competes_with', { stated: true });
    const old = this.db.prepare("SELECT id FROM kg_edges WHERE brand_id=? AND src=? AND stage='brand_profile' AND status='active'").all(b.id, bn.id) as { id: string }[];
    for (const e of old) if (!keep.has(e.id)) { this.db.prepare("UPDATE kg_edges SET status='stale', updated_at=? WHERE id=?").run(nowIso(), e.id); this.hist(b.id, 'edge', e.id, 'retire', { status: 'active' }, { status: 'stale' }, 'owner', 'Removed from the brand profile'); }
    return { nodes: keep.size + 1, edges: keep.size };
  }

  /**
   * Record a studio project in the graph: brand → campaign, the chosen concept as part of it, the platform it targets, the
   * products it features and the evidenced trends it cites. Structural edges (they describe what the team made), carrying
   * the cited fact ids as provenance.
   */
  recordProject(brandId: string, brandName: string, p: { projectId: string; title: string; platform: string; products: string[]; concept: { title: string; archetype: string; hook: string; evidence: { id: string; kind: string }[] } }) {
    const S = (evidence: string[] = []): LinkOpts => ({ confidence: 1, method: 'structural', kind: 'structural', stage: 'studio', evidence });
    const bn = this.upsertNode(brandId, 'brand', brandName, {}, 1);
    const cmp = this.upsertNode(brandId, 'campaign', p.title, { projectId: p.projectId, source: 'studio' }, 1);
    this.link(brandId, bn.id, cmp.id, 'runs_campaign', S());
    const facts = p.concept.evidence.filter((e) => e.kind === 'fact').map((e) => e.id);
    const cn = this.upsertNode(brandId, 'concept', p.concept.title, { projectId: p.projectId, archetype: p.concept.archetype, hook: p.concept.hook }, 1);
    this.link(brandId, cn.id, cmp.id, 'part_of', S(facts));
    this.link(brandId, cn.id, this.upsertNode(brandId, 'platform', p.platform, {}, 1).id, 'targets', S());
    for (const pr of p.products) { const ex = this.db.prepare("SELECT id FROM kg_nodes WHERE brand_id=? AND type='product' AND norm=?").get(brandId, canonicalLabel('product', pr)) as { id: string } | undefined; if (ex) this.link(brandId, cn.id, ex.id, 'features', S()); }
    for (const t of p.concept.evidence.filter((e) => e.kind === 'trend')) if (this.nodeOf(brandId, t.id)) this.link(brandId, cn.id, t.id, 'rides_trend', S());
    return { campaign: cmp.id, concept: cn.id };
  }

  /**
   * Retire edges a stage produced in an earlier run but did not re-assert in this one (the source no longer supports them).
   * Only call for stages that completed: a failed stage says nothing about whether its old edges still hold.
   */
  retireStale(brandId: string, runId: string, stages: string[]): number {
    if (!stages.length) return 0;
    const rows = this.db.prepare(`SELECT id, stage, run_id FROM kg_edges WHERE brand_id=? AND status='active' AND stage IN (${stages.map(() => '?').join(',')}) AND run_id IS NOT NULL AND run_id != ?`).all(brandId, ...stages, runId) as { id: string; stage: string; run_id: string }[];
    for (const r of rows) {
      this.db.prepare("UPDATE kg_edges SET status='stale', updated_at=? WHERE id=?").run(nowIso(), r.id);
      this.hist(brandId, 'edge', r.id, 'retire', { status: 'active', runId: r.run_id }, { status: 'stale' }, 'system', `Not re-confirmed by research run ${runId} (stage ${r.stage})`);
    }
    return rows.length;
  }

  /** Gap queries: what the graph does not know yet, so research and the studio can ask for it instead of inventing it. */
  gaps(brandId: string): { key: string; label: string; detail: string }[] {
    const count = (sql: string, ...a: unknown[]) => (this.db.prepare(sql).get(brandId, ...a) as { n: number }).n;
    const nodesOf = (t: string) => count("SELECT COUNT(*) n FROM kg_nodes n WHERE n.brand_id=? AND n.type=? AND EXISTS (SELECT 1 FROM kg_edges e WHERE (e.src=n.id OR e.dst=n.id) AND e.status='active')", t);
    const out: { key: string; label: string; detail: string }[] = [];
    if (!nodesOf('audience')) out.push({ key: 'audience', label: 'No audience', detail: 'Neither the brand profile nor comment data describes who the audience is.' });
    if (!nodesOf('competitor')) out.push({ key: 'competitors', label: 'No competitors', detail: 'Add competitors on the Brand page or run research with competitor identification.' });
    if (!nodesOf('trend')) out.push({ key: 'trends', label: 'No evidenced trends', detail: 'No source explicitly described a trend for this category yet.' });
    if (!nodesOf('product')) out.push({ key: 'products', label: 'No products', detail: 'List products in the brand profile or run research on the website.' });
    const unevidencedProducts = count("SELECT COUNT(*) n FROM kg_nodes n WHERE n.brand_id=? AND n.type='product' AND NOT EXISTS (SELECT 1 FROM kg_edges e JOIN kg_edge_evidence x ON x.edge_id=e.id WHERE e.dst=n.id AND e.status='active')");
    if (unevidencedProducts) out.push({ key: 'product_evidence', label: `${unevidencedProducts} product${unevidencedProducts === 1 ? '' : 's'} without a source`, detail: 'Stated in the profile but not yet confirmed on any fetched page.' });
    const comps = this.db.prepare("SELECT n.label FROM kg_nodes n WHERE n.brand_id=? AND n.type='competitor' AND NOT EXISTS (SELECT 1 FROM kg_edges e WHERE e.src=n.id AND e.relation='offers' AND e.status='active')").all(brandId) as { label: string }[];
    if (comps.length) out.push({ key: 'competitor_products', label: `Unknown offer for ${comps.length} competitor${comps.length === 1 ? '' : 's'}`, detail: comps.slice(0, 5).map((c) => c.label).join(', ') });
    const hyp = count("SELECT COUNT(*) n FROM kg_edges WHERE brand_id=? AND status='active' AND kind='hypothesis'");
    if (hyp) out.push({ key: 'hypotheses', label: `${hyp} unverified hypothes${hyp === 1 ? 'is' : 'es'}`, detail: 'Inferences, not facts: confirm or reject them before relying on them.' });
    return out;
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
    const rows = this.db.prepare("SELECT e.id, e.evidence FROM kg_edges e JOIN kg_edge_evidence x ON x.edge_id=e.id WHERE e.brand_id=? AND e.status='active' AND x.fact_id=?").all(brandId, factId) as { id: string; evidence: string }[];
    for (const r of rows) {
      const left = safeJson<string[]>(r.evidence, []).filter((x) => x !== factId);
      const stillGrounded = left.some((f) => (this.db.prepare("SELECT 1 FROM facts WHERE id=? AND status='grounded'").get(f)));
      this.db.prepare('UPDATE kg_edges SET evidence=?, updated_at=? WHERE id=?').run(JSON.stringify(left), nowIso(), r.id);
      this.db.prepare('DELETE FROM kg_edge_evidence WHERE edge_id=? AND fact_id=?').run(r.id, factId);
      if (!stillGrounded) this.correct(brandId, r.id, { status: 'corrected', confidence: 0, note: 'Supporting fact rejected' }, `Fact ${factId} rejected: ${reason}`, 'system');
    }
  }
  history(entityId: string) { return (this.db.prepare('SELECT * FROM kg_history WHERE entity_id=? ORDER BY ts').all(entityId) as Record<string, any>[]).map((r) => ({ id: r.id, action: r.action, before: safeJson(r.before, null), after: safeJson(r.after, null), actor: r.actor, reason: r.reason, ts: r.ts })); }

  graph(brandId: string, f: { types?: string[]; minConfidence?: number; includeInactive?: boolean; limit?: number } = {}): { nodes: KgNodeDto[]; edges: KgEdgeDto[] } {
    const edges = (this.db.prepare(`SELECT * FROM kg_edges WHERE brand_id=? ${f.includeInactive ? '' : "AND status NOT IN ('rejected','stale')"} AND confidence>=? ORDER BY confidence DESC LIMIT ?`).all(brandId, f.minConfidence ?? 0, f.limit ?? 2000) as Record<string, any>[]).map((r) => this.edto(r));
    let nodes = (this.db.prepare(`SELECT n.*, (SELECT COUNT(*) FROM kg_edges e WHERE (e.src=n.id OR e.dst=n.id) AND e.status NOT IN ('rejected','stale')) degree, (SELECT COUNT(*) FROM kg_edges e WHERE e.src=n.id OR e.dst=n.id) total FROM kg_nodes n WHERE n.brand_id=?`).all(brandId) as Record<string, any>[])
      .filter((r) => f.includeInactive || r.type === 'brand' || r.total === 0 || r.degree > 0).map((r) => this.ndto(r)); // hide nodes whose every edge was retired or rejected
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
      for (const id of frontier) for (const r of this.db.prepare("SELECT * FROM kg_edges WHERE brand_id=? AND status NOT IN ('rejected','stale') AND (src=? OR dst=?)").all(brandId, id, id) as Record<string, any>[]) {
        const e = this.edto(r); edges.set(e.id, e); for (const x of [e.src, e.dst]) if (!seen.has(x)) { seen.add(x); next.push(x); }
      }
      frontier = next;
    }
    return { nodes: [...seen].map((id) => this.node(id)!).filter(Boolean), edges: [...edges.values()] };
  }
  /** Shortest path (undirected BFS over active edges). */
  path(brandId: string, from: string, to: string, maxDepth = 6): { nodes: KgNodeDto[]; edges: KgEdgeDto[] } | null {
    const all = (this.db.prepare("SELECT * FROM kg_edges WHERE brand_id=? AND status NOT IN ('rejected','stale')").all(brandId) as Record<string, any>[]).map((r) => this.edto(r));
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
    const byKind = Object.fromEntries((this.db.prepare("SELECT kind, COUNT(*) n FROM kg_edges WHERE brand_id=? AND status='active' GROUP BY kind").all(brandId) as { kind: string; n: number }[]).map((r) => [r.kind, r.n]));
    const e = Object.values(byKind).reduce((a, b) => a + b, 0) + (this.db.prepare("SELECT COUNT(*) n FROM kg_edges WHERE brand_id=? AND status='corrected'").get(brandId) as { n: number }).n;
    const stale = (this.db.prepare("SELECT COUNT(*) n FROM kg_edges WHERE brand_id=? AND status='stale'").get(brandId) as { n: number }).n;
    return { nodes: n, edges: e, byKind, stale };
  }
  purge(brandId: string) { this.db.prepare('DELETE FROM kg_edge_evidence WHERE brand_id=?').run(brandId); this.db.prepare('DELETE FROM kg_fts WHERE brand_id=?').run(brandId); this.db.prepare('DELETE FROM kg_history WHERE brand_id=?').run(brandId); }
}
