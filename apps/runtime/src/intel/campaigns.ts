import { parseJson } from './studio-craft.js';
import type { BrandDto, CampaignDto, ConceptDto, OpportunityScore, ScoreComponent } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { BudgetService, ScoreWeights } from './budget.js';
import type { EvidenceService } from './evidence.js';
import type { CommentService } from './comments.js';
import type { PerformanceService } from './performance.js';
import type { CompetitorService, AudienceService } from './audience.js';
import type { KnowledgeGraph } from './graph.js';
import type { BrandService } from '../services/brands.js';
import type { WorkflowStore } from '../orchestration/stores.js';
import type { Crew } from './crew.js';
import { DEFAULT_WEIGHTS } from './budget.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError, isAbort } from '../errors.js';
import { clamp01, jaccard, normKey, overlap, tokens } from './text.js';

const LABELS: Record<keyof ScoreWeights, string> = { brandFit: 'Brand fit', audienceResonance: 'Audience resonance', evidenceStrength: 'Evidence strength', culturalRelevance: 'Cultural relevance', distinctiveness: 'Distinctiveness', feasibility: 'Feasibility', brandSafety: 'Brand safety' };
const RISKY = /\b(guarantee[ds]?|will go viral|viral guaranteed|cure|clinically|miracle|#1|number one|best in the world|healthiest|risk-free|100% natural|sugar-free|weight loss|politic|religio|alcohol|gambl|kids under|children under)\w*/i;
const FORMAT_COST: Record<string, number> = { image: 0.9, carousel: 0.8, text: 0.95, short_video: 0.65, video: 0.5, live: 0.4, ugc: 0.6, meme: 0.85, story: 0.85 };
const PLATFORM_FORMATS: Record<string, string[]> = { instagram: ['image', 'carousel', 'short_video', 'story', 'meme', 'ugc'], tiktok: ['short_video', 'ugc', 'meme', 'live'], youtube: ['video', 'short_video', 'live'], twitter: ['text', 'image', 'meme', 'short_video'], linkedin: ['text', 'image', 'carousel', 'video'], facebook: ['image', 'video', 'short_video', 'text', 'live'], threads: ['text', 'image', 'meme'], pinterest: ['image', 'short_video'] };

export interface ConceptInput { title: string; idea: string; hook?: string | null; format: string; platforms: string[]; rationale?: string | null; evidence?: { kind: string; id: string; label: string }[]; author?: string; method?: string }

/**
 * Campaign Studio. Each concept is scored on seven transparent components (weights adjustable, summing to 100). Every component
 * shows the signals behind it. The score is a relative prioritisation aid with a stated confidence — never a promise of reach or virality.
 */
export class CampaignService {
  addendum: (profileId: string) => string = () => '';
  constructor(private db: DB, private bus: EventBus, private gateway: ModelGateway, private budget: BudgetService, private evidence: EvidenceService, private comments: CommentService, private perf: PerformanceService,
    private competitors: CompetitorService, private audience: AudienceService, private graph: KnowledgeGraph, private brands: BrandService, private workflows: WorkflowStore, private crew: Crew, private hasModel: () => boolean) {}

  private cdto(r: Record<string, any>): ConceptDto { return { id: r.id, campaignId: r.campaign_id, title: r.title, idea: r.idea, hook: r.hook, format: r.format, platforms: safeJson(r.platforms, []), rationale: r.rationale, evidence: safeJson(r.evidence, []), score: safeJson(r.score, null as never), risks: safeJson(r.risks, []), status: r.status, author: r.author, method: r.method, decidedAt: r.decided_at, createdAt: r.created_at }; }
  get(brandId: string, id: string): CampaignDto {
    const r = this.db.prepare('SELECT * FROM campaigns WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new FoundryError('missing_input', 'Campaign not found');
    const concepts = (this.db.prepare('SELECT * FROM campaign_concepts WHERE campaign_id=? ORDER BY created_at').all(id) as Record<string, any>[]).map((x) => this.cdto(x)).sort((a, b) => (b.score?.total ?? 0) - (a.score?.total ?? 0));
    return { id: r.id, brandId: r.brand_id, name: r.name, objective: r.objective, brief: safeJson(r.brief, {}), status: r.status, weights: safeJson(r.weights, { ...DEFAULT_WEIGHTS }), workflowId: r.workflow_id, createdAt: r.created_at, updatedAt: r.updated_at, concepts };
  }
  list(brandId: string): CampaignDto[] { return (this.db.prepare('SELECT id FROM campaigns WHERE brand_id=? ORDER BY created_at DESC').all(brandId) as { id: string }[]).map((r) => this.get(brandId, r.id)); }
  create(brandId: string, i: { name: string; objective: string; brief?: Record<string, unknown> }): CampaignDto {
    const brand = this.brands.requireActive(brandId); const id = newId('cmpn');
    const wf = this.workflows.create(`Campaign: ${i.name}`, null, 'intel', 'running', brandId);
    this.db.prepare('INSERT INTO campaigns (id,brand_id,name,objective,brief,status,weights,workflow_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, brandId, i.name.slice(0, 120), i.objective.slice(0, 2000), JSON.stringify(i.brief ?? {}), 'draft', JSON.stringify(this.budget.settings().weights), wf.id, nowIso(), nowIso());
    this.graph.link(brandId, this.graph.upsertNode(brandId, 'brand', brand.name).id, this.graph.upsertNode(brandId, 'campaign', i.name, { campaignId: id }, 1).id, 'runs_campaign', { confidence: 1, method: 'user' });
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'campaigns' } });
    return this.get(brandId, id);
  }
  remove(brandId: string, id: string) { this.get(brandId, id); this.db.prepare('DELETE FROM campaigns WHERE id=?').run(id); }
  setWeights(brandId: string, id: string, weights: Partial<ScoreWeights>): CampaignDto {
    const c = this.get(brandId, id); const w = { ...c.weights, ...weights } as ScoreWeights; const sum = Object.values(w).reduce((a, b) => a + b, 0);
    if (Math.round(sum) !== 100) throw new FoundryError('bad_request', `Weights must sum to 100 (got ${sum})`);
    this.db.prepare('UPDATE campaigns SET weights=?, updated_at=? WHERE id=?').run(JSON.stringify(w), nowIso(), id);
    this.rescore(brandId, id); return this.get(brandId, id);
  }

  /* ── scoring ── */
  private context(brand: BrandDto) {
    const facts = this.evidence.facts(brand.id, { status: 'grounded' });
    const themes = this.comments.themes(brand.id);
    const trendFacts = facts.filter((f) => f.stage === 'trends');
    const compFacts = facts.filter((f) => f.stage === 'competitor_analysis');
    const perf = this.perf.summary(brand.id);
    const brandTerms = new Set(tokens([brand.positioning, brand.values, brand.tone, brand.description, brand.audience, ...brand.products, brand.name].filter(Boolean).join(' ')));
    const restricted = (brand.restrictions ?? '').split(/[,;\n]/).map((s) => s.trim().toLowerCase()).filter((s) => s.length > 2);
    const coverage = Math.min(1, (facts.length >= 20 ? 0.35 : facts.length / 57) + (themes.length ? 0.25 : 0) + (perf.items >= 10 ? 0.25 : perf.items / 40) + (trendFacts.length ? 0.15 : 0));
    return { facts, themes, trendFacts, compFacts, perf, brandTerms, restricted, coverage };
  }
  score(brand: BrandDto, c: ConceptInput, weights: ScoreWeights, siblings: ConceptInput[] = [], ctx = this.context(brand)): { score: OpportunityScore; risks: string[] } {
    const text = `${c.title} ${c.idea} ${c.hook ?? ''}`; const t = tokens(text); const tset = new Set(t);
    const comp: ScoreComponent[] = []; const risks: string[] = [];
    const push = (key: keyof ScoreWeights, value: number, explanation: string, signals: string[]) => { const v = clamp01(value); comp.push({ key, label: LABELS[key], weight: weights[key], value: +v.toFixed(3), points: +(v * weights[key]).toFixed(1), explanation, signals: signals.slice(0, 6) }); };

    const fitHits = [...ctx.brandTerms].filter((x) => tset.has(x));
    const restrictedHits = ctx.restricted.filter((r) => text.toLowerCase().includes(r));
    push('brandFit', restrictedHits.length ? 0.1 : ctx.brandTerms.size ? Math.min(1, 0.35 + fitHits.length / Math.max(4, Math.min(12, ctx.brandTerms.size * 0.25))) : 0.5,
      restrictedHits.length ? `Uses restricted terms: ${restrictedHits.join(', ')}` : ctx.brandTerms.size ? `${fitHits.length} overlaps with the brand's positioning, values, tone and products` : 'No positioning/values in the brand profile — neutral default', fitHits.length ? fitHits.map((x) => `matches “${x}”`) : ['no direct overlap']);
    if (restrictedHits.length) risks.push(`Mentions restricted topic(s): ${restrictedHits.join(', ')}`);

    const hitThemes = ctx.themes.filter((th) => th.terms.some((x) => tset.has(x)));
    const themeMass = hitThemes.reduce((s, th) => s + th.count * (th.sentiment < -0.2 ? 0.4 : 1), 0); const totalMass = ctx.themes.reduce((s, th) => s + th.count, 0) || 1;
    push('audienceResonance', ctx.themes.length ? Math.min(1, 0.2 + (themeMass / totalMass) * 2.2) : 0.35, ctx.themes.length ? `Touches ${hitThemes.length} of ${ctx.themes.length} comment themes (${Math.round((themeMass / totalMass) * 100)}% of discussion)` : 'No comment data yet — low-information default', hitThemes.map((th) => `theme “${th.theme}” (${th.count})`));

    const cited = (c.evidence ?? []).filter((e) => e.kind === 'fact' ? ctx.facts.some((f) => f.id === e.id) : true);
    const related = ctx.facts.filter((f) => overlap(tokens(f.statement), tset) >= 0.25 && f.claimType !== 'hypothesis');
    const srcDiv = new Set([...cited.filter((e) => e.kind === 'fact').flatMap((e) => ctx.facts.find((f) => f.id === e.id)?.evidence.map((x) => x.sourceId) ?? []), ...related.flatMap((f) => f.evidence.map((x) => x.sourceId))]).size;
    push('evidenceStrength', Math.min(1, cited.length * 0.15 + related.length * 0.04 + srcDiv * 0.08), `${cited.length} cited evidence item(s), ${related.length} related grounded facts across ${srcDiv} source(s)`, [...cited.map((e) => e.label), ...related.slice(0, 3).map((f) => f.statement)].map((s) => s.slice(0, 90)));

    const trendHits = ctx.trendFacts.filter((f) => overlap(tokens(f.statement), tset) >= 0.15);
    push('culturalRelevance', ctx.trendFacts.length ? Math.min(1, 0.25 + trendHits.length * 0.2) : 0.3, ctx.trendFacts.length ? `${trendHits.length} overlap(s) with trend sources from research` : 'No trend research yet — low-information default', trendHits.map((f) => f.statement.slice(0, 90)));

    const compSim = Math.max(0, ...ctx.compFacts.map((f) => jaccard(tokens(f.statement), t)));
    const sibSim = Math.max(0, ...siblings.filter((s) => s.title !== c.title).map((s) => jaccard(tokens(`${s.title} ${s.idea}`), t)));
    push('distinctiveness', 1 - Math.max(compSim * 1.6, sibSim), `Max similarity to competitor messaging ${Math.round(compSim * 100)}%, to other concepts ${Math.round(sibSim * 100)}%`, [`competitor overlap ${Math.round(compSim * 100)}%`, `concept overlap ${Math.round(sibSim * 100)}%`]);
    if (sibSim > 0.6) risks.push('Very similar to another concept in this campaign');

    const fmtFit = c.platforms.length ? c.platforms.filter((p) => (PLATFORM_FORMATS[p] ?? []).includes(c.format)).length / c.platforms.length : 0.5;
    const perfFmt = ctx.perf.byFormat.find((x) => x.key.startsWith(`${c.format} ·`)); const cost = FORMAT_COST[c.format] ?? 0.6;
    push('feasibility', cost * 0.55 + fmtFit * 0.35 + (perfFmt ? Math.min(0.1, perfFmt.medianIndex * 0.06) : 0.03), `Production effort for ${c.format} (${Math.round(cost * 100)}/100); fits ${Math.round(fmtFit * 100)}% of the chosen platforms${perfFmt ? `; this format runs at ${perfFmt.medianIndex}× baseline (n=${perfFmt.n})` : ''}`, [`format ${c.format}`, ...c.platforms.map((p) => `${p}: ${(PLATFORM_FORMATS[p] ?? []).includes(c.format) ? 'supported' : 'unusual format'}`)]);
    if (fmtFit < 1 && c.platforms.length) risks.push(`${c.format} is unusual on ${c.platforms.filter((p) => !(PLATFORM_FORMATS[p] ?? []).includes(c.format)).join(', ')}`);

    const risky = text.match(RISKY);
    push('brandSafety', risky || restrictedHits.length ? 0.1 : 1, risky ? `Contains a risky or unverifiable claim (“${risky[0]}”)` : restrictedHits.length ? 'Touches restricted topics' : 'No risky claims or restricted topics detected (rule-based check)', risky ? [risky[0]] : ['rule check passed']);
    if (risky) risks.push(`Risky/unverifiable claim: “${risky[0]}” — needs substantiation or removal`);

    const total = +comp.reduce((s, x) => s + x.points, 0).toFixed(1);
    const confidence = ctx.coverage >= 0.65 && cited.length >= 2 ? 'high' : ctx.coverage >= 0.35 ? 'medium' : 'low';
    return { score: { total, components: comp, confidence, coverage: +ctx.coverage.toFixed(2), caveat: 'A relative prioritisation score from the evidence collected so far — not a forecast of reach, sales or virality.' }, risks };
  }
  rescore(brandId: string, campaignId: string) {
    const c = this.get(brandId, campaignId); const brand = this.brands.require(brandId); const ctx = this.context(brand);
    const inputs = c.concepts.map((x) => ({ ...x }) as ConceptInput & { id: string });
    for (const x of inputs) { const { score, risks } = this.score(brand, x, c.weights as ScoreWeights, inputs, ctx); this.db.prepare('UPDATE campaign_concepts SET score=?, risks=? WHERE id=?').run(JSON.stringify(score), JSON.stringify(risks), x.id); }
  }

  addConcept(brandId: string, campaignId: string, i: ConceptInput): ConceptDto {
    const c = this.get(brandId, campaignId); const brand = this.brands.require(brandId);
    const { score, risks } = this.score(brand, i, c.weights as ScoreWeights, c.concepts as ConceptInput[]);
    const id = newId('cpt');
    this.db.prepare('INSERT INTO campaign_concepts (id,campaign_id,brand_id,title,idea,hook,format,platforms,rationale,evidence,score,risks,status,author,method,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, campaignId, brandId, i.title.slice(0, 160), i.idea.slice(0, 3000), i.hook ?? null, i.format, JSON.stringify(i.platforms), i.rationale ?? null, JSON.stringify(i.evidence ?? []), JSON.stringify(score), JSON.stringify(risks), 'proposed', i.author ?? 'user', i.method ?? 'user', nowIso());
    this.rescore(brandId, campaignId);
    this.db.prepare("UPDATE campaigns SET status=CASE WHEN status='draft' THEN 'concepts_ready' ELSE status END, updated_at=? WHERE id=?").run(nowIso(), campaignId);
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'campaigns', campaignId } });
    return this.get(brandId, campaignId).concepts.find((x) => x.id === id)!;
  }
  /** Human concept approval. Production refuses concepts that were not approved here. */
  decide(brandId: string, conceptId: string, status: 'approved' | 'rejected'): ConceptDto {
    const r = this.db.prepare('SELECT campaign_id FROM campaign_concepts WHERE id=? AND brand_id=?').get(conceptId, brandId) as { campaign_id: string } | undefined; if (!r) throw new FoundryError('missing_input', 'Concept not found');
    this.db.prepare('UPDATE campaign_concepts SET status=?, decided_at=? WHERE id=?').run(status, nowIso(), conceptId);
    if (status === 'approved') { this.db.prepare("UPDATE campaigns SET status='approved', updated_at=? WHERE id=? AND status IN ('draft','concepts_ready')").run(nowIso(), r.campaign_id); const c = this.get(brandId, r.campaign_id); const k = c.concepts.find((x) => x.id === conceptId)!; this.graph.link(brandId, this.graph.upsertNode(brandId, 'campaign', c.name).id, this.graph.upsertNode(brandId, 'concept', k.title, { conceptId }, 0.9).id, 'uses_concept', { confidence: 1, method: 'human_approval' }); }
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'campaigns', campaignId: r.campaign_id } });
    return this.get(brandId, r.campaign_id).concepts.find((x) => x.id === conceptId)!;
  }

  /** Bobo proposes, Ava checks. With no model, concepts are built from evidence with transparent templates (labelled as such). */
  async generate(brandId: string, campaignId: string, signal?: AbortSignal): Promise<ConceptDto[]> {
    const c = this.get(brandId, campaignId); const brand = this.brands.require(brandId); const ctx = this.context(brand);
    const platforms = ((c.brief.platforms as string[] | undefined) ?? []).length ? (c.brief.platforms as string[]) : [...new Set(this.db.prepare('SELECT platform FROM social_accounts WHERE brand_id=? AND authorized=1').all(brandId).map((x) => (x as { platform: string }).platform))].slice(0, 3);
    const plats = platforms.length ? platforms : ['instagram'];
    const wf = c.workflowId;
    if (wf) { this.crew.say(wf, 'mira', 'bobo', 'task_assignment', `Campaign "${c.name}": propose at least three distinct, evidence-backed concepts. Objective: ${c.objective}`); this.crew.work('bobo', wf, 'thinking', `Concepts for ${c.name}`); }
    const made: ConceptDto[] = [];
    try {
      if (this.hasModel()) {
        const facts = ctx.facts.filter((f) => f.claimType !== 'hypothesis').slice(0, 70); const hyps = ctx.facts.filter((f) => f.claimType === 'hypothesis').slice(0, 10);
        try {
          const res = await this.gateway.call({ agentId: 'bobo', workflowId: wf, purpose: 'campaign.concepts', json: true, signal, messages: [
            { role: 'system', content: `You are Bobo, Creative and Ideation at Foundry. Propose 3 to 5 DISTINCT campaign concepts for ${brand.name}. Each must cite fact ids from the list as evidence. Respect restrictions: ${brand.restrictions ?? 'none'}. Tone: ${brand.tone ?? 'brand-appropriate'}. Never promise virality or results. Formats: image, carousel, short_video, video, meme, ugc, story, text. Platforms: ${plats.join(', ')}.\n${this.addendum('creative-strategy')}\nReturn JSON {"concepts":[{"title":"","idea":"2-3 sentences","hook":"opening line","format":"","platforms":[""],"rationale":"why, referencing evidence","fact_ids":[""]}]}` },
            { role: 'user', content: `Campaign: ${c.name}\nObjective: ${c.objective}\nBrief: ${JSON.stringify(c.brief)}\nAudience themes: ${ctx.themes.slice(0, 8).map((t) => `${t.theme} (${t.count})`).join('; ') || 'none yet'}\nFacts:\n${[...facts, ...hyps].map((f) => `[${f.id}] (${f.claimType}) ${f.statement}`).join('\n')}` }] });
          const out = parseJson<any>(res.text) as { concepts?: { title?: string; idea?: string; hook?: string; format?: string; platforms?: string[]; rationale?: string; fact_ids?: string[] }[] };
          for (const k of (out.concepts ?? []).slice(0, 5)) {
            if (!k.title || !k.idea) continue;
            const ev = (k.fact_ids ?? []).map((id) => ctx.facts.find((f) => f.id === id)).filter(Boolean).map((f) => ({ kind: 'fact', id: f!.id, label: f!.statement.slice(0, 140) }));
            made.push(this.addConcept(brandId, campaignId, { title: k.title, idea: k.idea, hook: k.hook ?? null, format: String(k.format ?? 'short_video').toLowerCase(), platforms: (k.platforms ?? plats).map((p) => String(p).toLowerCase()), rationale: k.rationale ?? null, evidence: ev, author: 'bobo', method: `model:${res.model}` }));
          }
        } catch (e) { if (isAbort(e)) throw e; }
      }
      if (made.length < 3) for (const k of this.templates(brand, c, ctx, plats).slice(0, 3 - made.length + 1)) { if (made.length >= 3 && made.length >= (this.hasModel() ? 3 : 4)) break; made.push(this.addConcept(brandId, campaignId, k)); }
      // distinctness check: drop near-duplicates (keep the higher score)
      const all = this.get(brandId, campaignId).concepts.filter((x) => made.some((m) => m.id === x.id));
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (all[j].status === 'proposed' && jaccard(tokens(`${all[i].title} ${all[i].idea}`), tokens(`${all[j].title} ${all[j].idea}`)) > 0.7) this.db.prepare("UPDATE campaign_concepts SET status='rejected', risks=json_insert(risks,'$[#]','Auto-rejected: near-duplicate of another concept') WHERE id=?").run(all[j].id);
    } finally {
      if (wf) { this.crew.idle('bobo'); this.crew.say(wf, 'bobo', 'ava', 'review_request', `${made.length} concept(s) for "${c.name}" are scored and ready for your review.`); }
    }
    return this.get(brandId, campaignId).concepts;
  }
  private templates(brand: BrandDto, c: CampaignDto, ctx: ReturnType<CampaignService['context']>, plats: string[]): ConceptInput[] {
    const out: ConceptInput[] = []; const p = plats.slice(0, 2);
    const q = ctx.themes.find((t) => t.questions >= 2); const pos = ctx.themes.find((t) => t.sentiment > 0.15) ?? ctx.themes[0];
    const product = brand.products[0] ?? brand.name; const tagFact = (f?: { id: string; statement: string }) => (f ? [{ kind: 'fact', id: f.id, label: f.statement.slice(0, 140) }] : []);
    const factFor = (term: string) => ctx.facts.find((f) => normKey(f.statement).includes(normKey(term)));
    if (q) out.push({ title: `Answering “${q.theme}”`, idea: `A short series where ${brand.name} answers the most common audience question about ${q.theme}, in the brand's own tone. Each post opens with a real (anonymised) question pattern.`, hook: `You asked about ${q.theme} — here's the honest answer.`, format: 'short_video', platforms: p, rationale: `${q.questions} recurring questions about "${q.theme}" in comments.`, evidence: tagFact(factFor(q.theme)), author: 'bobo', method: 'template (no model configured)' });
    if (pos) out.push({ title: `Celebrating ${pos.theme}`, idea: `Turn the positive conversation around ${pos.theme} into a community moment: invite fans to share their own ${pos.theme} stories with ${product}, and feature a selection (with permission).`, hook: `Tell us your ${pos.theme} moment with ${product}.`, format: 'ugc', platforms: p, rationale: `"${pos.theme}" is one of the most discussed themes (${pos.count} comments).`, evidence: tagFact(factFor(pos.theme)), author: 'bobo', method: 'template (no model configured)' });
    const fmt = ctx.perf.byFormat[0]; const kind = fmt?.key.split(' · ')[0] ?? 'carousel';
    out.push({ title: `${product}: the story behind it`, idea: `A ${kind.replace('_', ' ')} explaining what makes ${product} distinctive${brand.positioning ? `, anchored on the positioning “${brand.positioning.slice(0, 80)}”` : ''}. Uses only verified product facts from research.`, hook: `What actually goes into ${product}?`, format: kind, platforms: p, rationale: fmt ? `${fmt.key} is the best-performing format so far (${fmt.medianIndex}× baseline, n=${fmt.n}).` : 'Product-truth content built from grounded website facts.', evidence: tagFact(ctx.facts.find((f) => f.stage === 'products' || f.stage === 'official_website')), author: 'bobo', method: 'template (no model configured)' });
    const tr = ctx.trendFacts[0];
    out.push({ title: `${brand.name} × culture moment`, idea: `A light, on-brand meme format reacting to a current ${brand.category ?? 'category'} conversation${tr ? ` identified in research` : ''}, reviewed by Ava for brand safety before production.`, hook: 'POV: …', format: 'meme', platforms: p, rationale: tr ? `Trend source: ${tr.statement.slice(0, 100)}` : 'Low-cost format to test cultural relevance (no trend research yet).', evidence: tagFact(tr), author: 'bobo', method: 'template (no model configured)' });
    if (out.length < 3) out.push({ title: `${c.name}: behind the scenes`, idea: `Show the people and process behind ${brand.name} in a short, authentic format aligned with the objective: ${c.objective.slice(0, 120)}.`, hook: 'Ever wondered how this is made?', format: 'short_video', platforms: p, rationale: 'Authenticity-led content; feasible with existing assets.', evidence: [], author: 'bobo', method: 'template (no model configured)' });
    return out;
  }
}
