import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { makeHarness, type Harness } from './helpers.js';
import { canonicalLabel, edgeKindFor } from '../src/intel/graph.js';

let h: Harness;
beforeEach(async () => { h = await makeHarness(); });
afterEach(async () => { await h.cleanup(); });
const brand = (extra: Record<string, unknown> = {}) => h.f.brands.create({ name: 'Lumen & Leaf', domain: 'lumen.test', category: 'skincare', products: [], ...extra } as never);
const fact = (brandId: string, object: string, predicate = 'offers_product') => h.f.intel.evidence.addFact({ brandId, subject: 'Lumen & Leaf', predicate, object, statement: `It sells ${object}`, claimType: 'stated', confidence: 0.9, method: 'user_profile', evidence: [] });

describe('knowledge graph', () => {
  it('canonicalises product names so surface variants share one stable node id and keep aliases', () => {
    expect(canonicalLabel('product', 'The Glow Serum 30ml')).toBe(canonicalLabel('product', 'glow-serum'));
    const b = brand(); const g = h.f.intel.graph;
    const a = g.upsertNode(b.id, 'product', 'Glow Serum'); const c = g.upsertNode(b.id, 'product', 'The Glow Serum 30 ml'); const d = g.upsertNode(b.id, 'product', 'glow_serum');
    expect(new Set([a.id, c.id, d.id]).size).toBe(1);
    expect(g.node(a.id)!.label).toBe('Glow Serum'); expect(g.node(a.id)!.aliases).toEqual(['The Glow Serum 30 ml', 'glow_serum']);
    // themes are not product-normalised ("2 pack" is meaningful text there)
    expect(g.upsertNode(b.id, 'theme', 'Pack of 2').id).not.toBe(g.upsertNode(b.id, 'theme', 'Pack').id);
  });

  it('enforces typed directed relations and labels edges as stated / fact / hypothesis honestly', () => {
    const b = brand(); const g = h.f.intel.graph;
    const bn = g.upsertNode(b.id, 'brand', 'Lumen & Leaf'); const pn = g.upsertNode(b.id, 'product', 'Glow Serum');
    expect(() => g.link(b.id, pn.id, bn.id, 'offers', { confidence: 0.9, method: 'extracted' })).toThrow(/goes from brand\/competitor to product/);
    expect(g.link(b.id, bn.id, pn.id, 'offers', { confidence: 0.9, method: 'user_profile' }).kind).toBe('stated');
    const f = fact(b.id, 'Night Balm');
    const nb = g.upsertNode(b.id, 'product', 'Night Balm');
    expect(g.link(b.id, bn.id, nb.id, 'offers', { confidence: 0.8, method: 'extracted', evidence: [f.id] }).kind).toBe('fact');
    const ins = g.upsertNode(b.id, 'insight', 'Morning routines may resonate');
    expect(g.link(b.id, bn.id, ins.id, 'opportunity', { confidence: 0.4, method: 'model' }).kind).toBe('hypothesis'); // a "fact" with no evidence is an inference
    expect(edgeKindFor('opportunity_analysis')).toBe('hypothesis'); expect(edgeKindFor('human_approval')).toBe('stated');
    expect(g.stats(b.id).byKind).toMatchObject({ fact: 1, hypothesis: 1 }); expect(g.stats(b.id).byKind.stated).toBeGreaterThanOrEqual(1); // + whatever the profile states
  });

  it('retires edges a later run of the same stage no longer supports, and revives them when support returns', () => {
    const b = brand(); const g = h.f.intel.graph;
    const bn = g.upsertNode(b.id, 'brand', 'Lumen & Leaf');
    const p1 = g.upsertNode(b.id, 'product', 'Glow Serum'); const p2 = g.upsertNode(b.id, 'product', 'Old Toner');
    const keep = g.link(b.id, bn.id, p1.id, 'offers', { confidence: 0.9, method: 'user_profile', runId: 'run1', stage: 'products' });
    const drop = g.link(b.id, bn.id, p2.id, 'offers', { confidence: 0.9, method: 'user_profile', runId: 'run1', stage: 'products' });
    const other = g.link(b.id, bn.id, g.upsertNode(b.id, 'value', 'Calm').id, 'stands_for', { confidence: 0.9, method: 'user_profile', runId: 'run1', stage: 'knowledge_graph' });
    g.link(b.id, bn.id, p1.id, 'offers', { confidence: 0.9, method: 'user_profile', runId: 'run2', stage: 'products' });
    expect(g.retireStale(b.id, 'run2', ['products'])).toBe(1);
    expect(g.edge(drop.id)!.status).toBe('stale'); expect(g.edge(keep.id)!.status).toBe('active');
    expect(g.edge(other.id)!.status).toBe('active'); // a stage that did not run says nothing about its edges
    expect(g.graph(b.id).nodes.map((n) => n.label)).not.toContain('Old Toner'); // only stale edges → hidden
    expect(g.graph(b.id, { includeInactive: true }).nodes.map((n) => n.label)).toContain('Old Toner');
    expect(g.history(drop.id).map((x) => x.action)).toEqual(['create', 'retire']);
    g.link(b.id, bn.id, p2.id, 'offers', { confidence: 0.9, method: 'user_profile', runId: 'run3', stage: 'products' });
    expect(g.edge(drop.id)!.status).toBe('active'); expect(g.edge(drop.id)!.lastSeen >= g.edge(drop.id)!.firstSeen).toBe(true);
    expect(g.edge(drop.id)!.runId).toBe('run3');
  });

  it('a human correction is never overwritten by automatic re-assertion; fact rejection uses the evidence join table', () => {
    const b = brand(); const g = h.f.intel.graph;
    const bn = g.upsertNode(b.id, 'brand', 'Lumen & Leaf'); const pn = g.upsertNode(b.id, 'product', 'Glow Serum');
    const f = fact(b.id, 'Glow Serum');
    const e = g.link(b.id, bn.id, pn.id, 'offers', { confidence: 0.8, method: 'extracted', evidence: [f.id] });
    g.onFactRejected(b.id, f.id, 'discontinued');
    expect(g.edge(e.id)).toMatchObject({ status: 'corrected', confidence: 0 });
    g.link(b.id, bn.id, pn.id, 'offers', { confidence: 0.95, method: 'extracted', evidence: [f.id], runId: 'r9', stage: 'products' });
    expect(g.edge(e.id)!.status).toBe('corrected');
  });

  it('reports gaps instead of inventing entities', () => {
    const b = brand(); const g = h.f.intel.graph;
    const keys = () => g.gaps(b.id).map((x) => x.key);
    expect(keys()).toEqual(expect.arrayContaining(['audience', 'competitors', 'trends', 'products']));
    const bn = g.upsertNode(b.id, 'brand', 'Lumen & Leaf');
    g.link(b.id, bn.id, g.upsertNode(b.id, 'product', 'Glow Serum').id, 'offers', { confidence: 0.9, method: 'user_profile' });
    expect(keys()).toContain('product_evidence'); expect(keys()).not.toContain('products');
    g.link(b.id, bn.id, g.upsertNode(b.id, 'competitor', 'Rival Co').id, 'competes_with', { confidence: 0.9, method: 'user_profile' });
    expect(g.gaps(b.id).find((x) => x.key === 'competitor_products')?.detail).toBe('Rival Co');
  });
});

describe('graph from the brand profile', () => {
  it('builds stated nodes on create, follows edits, and keeps owner corrections', () => {
    const b = h.f.brands.create({ name: 'Northwind Tea', category: 'tea', products: ['Morning Blend', 'Night Blend'], values: 'organic, fair trade', audience: 'Busy commuters who want calm. They buy online.', competitors: ['Leafy Co'] } as never);
    const g = h.f.intel.graph; const nodes = () => g.graph(b.id).nodes; const has = (t: string, l: string) => nodes().some((n) => n.type === t && n.label === l);
    expect(has('brand', 'Northwind Tea') && has('product', 'Morning Blend') && has('product', 'Night Blend') && has('value', 'organic') && has('value', 'fair trade') && has('theme', 'tea') && has('competitor', 'Leafy Co')).toBe(true);
    expect(has('audience', 'Busy commuters who want calm')).toBe(true);
    expect(g.graph(b.id).edges.every((e) => e.kind === 'stated' && e.method === 'user_profile')).toBe(true);
    expect(g.gaps(b.id).map((x) => x.key)).not.toContain('products');
    // removing a product retires its profile edge (history kept); a corrected edge is never overwritten
    const night = g.graph(b.id).edges.find((e) => e.relation === 'offers' && nodes().find((n) => n.id === e.dst)!.label === 'Night Blend')!;
    const comp = g.graph(b.id).edges.find((e) => e.relation === 'competes_with')!; g.correct(b.id, comp.id, { status: 'rejected' }, 'Not a competitor');
    h.f.brands.update(b.id, { products: ['Morning Blend'], competitors: [] } as never);
    expect(g.edge(night.id)!.status).toBe('stale'); expect(g.history(night.id).at(-1)).toMatchObject({ action: 'retire', reason: 'Removed from the brand profile' });
    expect(g.edge(comp.id)!.status).toBe('rejected');
  });
});
