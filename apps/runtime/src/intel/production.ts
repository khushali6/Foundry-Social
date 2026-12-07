import { parseJson } from './studio-craft.js';
import type { BrandDto, DraftDto, QaCheck } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ModelGateway } from '../providers/gateway.js';
import type { EvidenceService } from './evidence.js';
import type { CampaignService } from './campaigns.js';
import type { BrandService } from '../services/brands.js';
import type { PerformanceService } from './performance.js';
import type { Crew } from './crew.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError, isAbort } from '../errors.js';
import { hashtags, normKey, tokens } from './text.js';

/** Platform limits used by Ava's QA (characters / hashtags). Conservative public limits; a failing check blocks scheduling. */
export const PLATFORM_SPECS: Record<string, { caption: number; hashtags: number; altText?: number; note?: string }> = {
  instagram: { caption: 2200, hashtags: 30, altText: 100 }, tiktok: { caption: 2200, hashtags: 30 }, youtube: { caption: 5000, hashtags: 15, note: 'Title max 100 chars' },
  twitter: { caption: 280, hashtags: 5 }, linkedin: { caption: 3000, hashtags: 10 }, facebook: { caption: 63206, hashtags: 10 }, threads: { caption: 500, hashtags: 5 }, pinterest: { caption: 500, hashtags: 20 },
};
const CLAIM = /\b(best[- ](selling|tasting|in (the )?(world|country|class|uk|india|us|usa))|the best \w+(?: \w+)? (ever|in|on|around)|#1|number one|no\.? ?1|healthiest|healthy|clinically|proven|guarantee[ds]?|cure[sd]?|100%|all[- ]natural|sugar[- ]free|award[- ]winning|most loved|favourite in|favorite in|fastest|cheapest|lowest price|only brand|first ever)\b/gi;
const VIRAL = /\b(will go viral|guaranteed (reach|views|results)|go viral guaranteed|instant(ly)? viral)\b/i;

/**
 * Content production: Nia drafts platform-specific copy from an approved concept, Bobo writes alternatives, and Ava runs QA
 * (platform specs, brand restrictions, unsubstantiated claims, virality promises, competitor mentions). Drafts that fail a
 * blocking check cannot be scheduled.
 */
export class ProductionService {
  addendum: (profileId: string) => string = () => '';
  constructor(private db: DB, private bus: EventBus, private gateway: ModelGateway, private evidence: EvidenceService, private campaigns: CampaignService, private brands: BrandService, private perf: PerformanceService, private crew: Crew, private hasModel: () => boolean) {}

  private dto(r: Record<string, any>): DraftDto { return { id: r.id, brandId: r.brand_id, campaignId: r.campaign_id, conceptId: r.concept_id, platform: r.platform, format: r.format, caption: r.caption, script: r.script, shotList: safeJson(r.shot_list, []), hashtags: safeJson(r.hashtags, []), altText: r.alt_text, mediaUrl: r.media_url, variantOf: r.variant_of, author: r.author, method: r.method, status: r.status, qa: safeJson(r.qa, null), createdAt: r.created_at, updatedAt: r.updated_at }; }
  get(brandId: string, id: string): DraftDto { const r = this.db.prepare('SELECT * FROM content_drafts WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new FoundryError('missing_input', 'Draft not found'); return this.dto(r); }
  list(brandId: string, f: { campaignId?: string; status?: string } = {}): DraftDto[] {
    const w = ['brand_id=?']; const a: unknown[] = [brandId]; if (f.campaignId) { w.push('campaign_id=?'); a.push(f.campaignId); } if (f.status) { w.push('status=?'); a.push(f.status); }
    return (this.db.prepare(`SELECT * FROM content_drafts WHERE ${w.join(' AND ')} ORDER BY created_at DESC`).all(...a) as Record<string, any>[]).map((r) => this.dto(r));
  }
  private snap(brandId: string, d: { id: string; caption: string; script: string | null; hashtags: string[]; altText: string | null; mediaUrl: string | null }, author: string, note: string) {
    this.db.prepare('INSERT INTO draft_revisions (id,draft_id,brand_id,caption,script,hashtags,alt_text,media_url,author,note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(newId('rev'), d.id, brandId, d.caption, d.script, JSON.stringify(d.hashtags), d.altText, d.mediaUrl, author, note, nowIso());
  }
  revisions(brandId: string, id: string) { this.get(brandId, id); return (this.db.prepare('SELECT * FROM draft_revisions WHERE draft_id=? AND brand_id=? ORDER BY created_at DESC, rowid DESC').all(id, brandId) as Record<string, any>[]).map((r) => ({ id: r.id, caption: r.caption, script: r.script, hashtags: safeJson<string[]>(r.hashtags, []), altText: r.alt_text, mediaUrl: r.media_url, author: r.author, note: r.note, createdAt: r.created_at })); }
  restore(brandId: string, id: string, revId: string) { const r = this.revisions(brandId, id).find((x) => x.id === revId); if (!r) throw new FoundryError('missing_input', 'Revision not found'); return this.update(brandId, id, { caption: r.caption, script: r.script, hashtags: r.hashtags, altText: r.altText, mediaUrl: r.mediaUrl }, `Restored revision from ${r.createdAt.slice(0, 16)}`); }
  private insert(brandId: string, d: Omit<DraftDto, 'id' | 'brandId' | 'status' | 'qa' | 'createdAt' | 'updatedAt'>): DraftDto {
    const id = newId('drf'); const tags = d.hashtags.length ? d.hashtags : hashtags(d.caption);
    this.db.prepare('INSERT INTO content_drafts (id,brand_id,campaign_id,concept_id,platform,format,caption,script,shot_list,hashtags,alt_text,media_url,variant_of,author,method,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(id, brandId, d.campaignId, d.conceptId, d.platform, d.format, d.caption, d.script, JSON.stringify(d.shotList), JSON.stringify(tags), d.altText, d.mediaUrl, d.variantOf, d.author, d.method, 'draft', nowIso(), nowIso());
    this.snap(brandId, { id, caption: d.caption, script: d.script, hashtags: tags, altText: d.altText, mediaUrl: d.mediaUrl }, d.author, d.variantOf ? 'Alternative drafted' : 'First draft');
    this.review(brandId, id);
    return this.get(brandId, id);
  }
  update(brandId: string, id: string, p: Partial<Pick<DraftDto, 'caption' | 'script' | 'shotList' | 'hashtags' | 'altText' | 'mediaUrl' | 'platform'>>, note = 'Edited by you'): DraftDto {
    const d = this.get(brandId, id); if (['scheduled', 'published'].includes(d.status)) throw new FoundryError('bad_request', 'Scheduled or published drafts cannot be edited');
    if (p.mediaUrl && !/^https:\/\//.test(p.mediaUrl)) throw new FoundryError('bad_request', 'Media URL must be a public https URL');
    const n = { ...d, ...p }; this.db.prepare('UPDATE content_drafts SET caption=?, script=?, shot_list=?, hashtags=?, alt_text=?, media_url=?, platform=?, updated_at=? WHERE id=?').run(n.caption, n.script, JSON.stringify(n.shotList), JSON.stringify(p.hashtags ?? hashtags(n.caption)), n.altText, n.mediaUrl, n.platform, nowIso(), id);
    this.snap(brandId, { id, caption: n.caption, script: n.script, hashtags: p.hashtags ?? hashtags(n.caption), altText: n.altText, mediaUrl: n.mediaUrl }, 'you', note);
    this.review(brandId, id); return this.get(brandId, id);
  }
  remove(brandId: string, id: string) { const d = this.get(brandId, id); if (d.status === 'scheduled') throw new FoundryError('bad_request', 'Cancel the scheduled post first'); this.db.prepare('DELETE FROM content_drafts WHERE id=?').run(id); }

  /** Ava's QA. Deterministic checks (always) — the result is stored on the draft and decides whether it may be scheduled. */
  review(brandId: string, id: string): DraftDto {
    const d = this.get(brandId, id); const brand = this.brands.require(brandId); const checks: QaCheck[] = [];
    const spec = PLATFORM_SPECS[d.platform];
    checks.push(spec ? { key: 'length', label: 'Caption length', passed: d.caption.length <= spec.caption, severity: 'block', detail: `${d.caption.length}/${spec.caption} characters on ${d.platform}` } : { key: 'platform', label: 'Platform', passed: false, severity: 'block', detail: `Unknown platform "${d.platform}"` });
    if (spec) checks.push({ key: 'hashtags', label: 'Hashtag count', passed: d.hashtags.length <= spec.hashtags, severity: 'block', detail: `${d.hashtags.length}/${spec.hashtags} hashtags` });
    checks.push({ key: 'empty', label: 'Has copy', passed: d.caption.trim().length >= 3, severity: 'block', detail: d.caption.trim().length >= 3 ? 'Caption present' : 'Caption is empty' });
    const restricted = (brand.restrictions ?? '').split(/[,;\n]/).map((s) => s.trim().toLowerCase()).filter((s) => s.length > 2);
    const text = `${d.caption}\n${d.script ?? ''}`.toLowerCase(); const hit = restricted.filter((r) => text.includes(r));
    checks.push({ key: 'restrictions', label: 'Brand restrictions', passed: !hit.length, severity: 'block', detail: hit.length ? `Mentions restricted: ${hit.join(', ')}` : restricted.length ? `None of ${restricted.length} restricted terms used` : 'No restrictions in brand profile' });
    const viral = `${d.caption} ${d.script ?? ''}`.match(VIRAL);
    checks.push({ key: 'no_virality_promise', label: 'No performance promises', passed: !viral, severity: 'block', detail: viral ? `Promises results: “${viral[0]}”` : 'No virality/results promises' });
    const claims = [...new Set([...`${d.caption} ${d.script ?? ''}`.matchAll(CLAIM)].map((m) => m[0].toLowerCase()))];
    const grounded = this.evidence.facts(brandId, { status: 'grounded' }).filter((f) => f.claimType === 'observed' || f.claimType === 'stated');
    const unsupported = claims.filter((c) => !grounded.some((f) => f.evidence.some((e) => e.grounded && normKey(e.excerpt).includes(normKey(c))) && overlapAny(f.statement, d.caption)));
    checks.push({ key: 'claims', label: 'Claims substantiated', passed: !unsupported.length, severity: 'block', detail: unsupported.length ? `Unsubstantiated claim(s): ${unsupported.join(', ')} — add evidence or remove` : claims.length ? 'Claims match grounded evidence' : 'No comparative/health/absolute claims' });
    const comps = (this.db.prepare("SELECT name FROM competitors WHERE brand_id=? AND status='confirmed'").all(brandId) as { name: string }[]).filter((c) => text.includes(c.name.toLowerCase()));
    checks.push({ key: 'competitors', label: 'Competitor mentions', passed: !comps.length, severity: 'warn', detail: comps.length ? `Mentions ${comps.map((c) => c.name).join(', ')} — comparative advertising needs legal review` : 'No competitor names' });
    if (spec?.altText !== undefined && ['image', 'carousel', 'meme'].includes(d.format)) checks.push({ key: 'alt_text', label: 'Alt text', passed: !!d.altText && d.altText.length <= 1000, severity: 'warn', detail: d.altText ? 'Alt text present' : 'Add alt text for accessibility' });
    checks.push({ key: 'media', label: 'Media attached', passed: !!d.mediaUrl || d.format === 'text', severity: d.format === 'text' ? 'warn' : 'block', detail: d.mediaUrl ? 'Public media URL set' : d.format === 'text' ? 'Text post' : `A ${d.format} post needs a public https media URL before scheduling` });
    for (const g of this.perf.guidelines(brandId)) if (/avoid|never|don't|do not/i.test(g.text)) { const words = tokens(g.text).filter((w) => !['avoid', 'never', 'use', 'posts'].includes(w)); const v = words.some((w) => text.includes(w)) && words.length <= 4; if (v) checks.push({ key: `guideline_${g.id}`, label: 'Brand guideline', passed: false, severity: 'warn', detail: `May conflict with guideline: ${g.text}` }); }
    const passed = checks.every((c) => c.passed || c.severity === 'warn');
    this.db.prepare('UPDATE content_drafts SET qa=?, status=CASE WHEN status IN (\'scheduled\',\'published\') THEN status ELSE ? END, updated_at=? WHERE id=?').run(JSON.stringify({ passed, checks, reviewedAt: nowIso() }), passed ? 'qa_passed' : 'qa_failed', nowIso(), id);
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'drafts', draftId: id } });
    return this.get(brandId, id);
  }

  /** Nia drafts copy for each platform of an approved concept; Bobo adds one alternative. */
  async produce(brandId: string, conceptId: string, signal?: AbortSignal): Promise<DraftDto[]> {
    const r = this.db.prepare('SELECT campaign_id FROM campaign_concepts WHERE id=? AND brand_id=?').get(conceptId, brandId) as { campaign_id: string } | undefined; if (!r) throw new FoundryError('missing_input', 'Concept not found');
    const camp = this.campaigns.get(brandId, r.campaign_id); const k = camp.concepts.find((x) => x.id === conceptId)!;
    if (k.status !== 'approved') throw new FoundryError('permission', 'Only concepts you have approved can go into production');
    const brand = this.brands.require(brandId); const out: DraftDto[] = []; const wf = camp.workflowId;
    if (wf) { this.crew.say(wf, 'mira', 'nia', 'task_assignment', `Concept "${k.title}" is approved. Please draft ${k.platforms.join(', ')} copy.`); this.crew.work('nia', wf, 'working', `Drafting “${k.title}”`); }
    try {
      for (const platform of k.platforms.length ? k.platforms : ['instagram']) {
        let draft = this.hasModel() ? await this.modelDraft(brand, k, platform, 'nia', wf, signal).catch((e) => { if (isAbort(e)) throw e; return null; }) : null;
        draft ??= this.templateDraft(brand, k, platform);
        const main = this.insert(brandId, { campaignId: camp.id, conceptId, platform, format: k.format, ...draft, mediaUrl: null, variantOf: null });
        out.push(main);
        if (wf) this.crew.work('bobo', wf, 'thinking', `Alternative for ${platform}`);
        let alt = this.hasModel() ? await this.modelDraft(brand, k, platform, 'bobo', wf, signal, main.caption).catch((e) => { if (isAbort(e)) throw e; return null; }) : null;
        alt ??= this.templateDraft(brand, k, platform, true);
        out.push(this.insert(brandId, { campaignId: camp.id, conceptId, platform, format: k.format, ...alt, mediaUrl: null, variantOf: main.id }));
      }
      this.db.prepare("UPDATE campaigns SET status='in_production', updated_at=? WHERE id=? AND status IN ('approved','concepts_ready')").run(nowIso(), camp.id);
    } finally {
      if (wf) { this.crew.idle('nia'); this.crew.idle('bobo'); this.crew.say(wf, 'nia', 'ava', 'review_request', `${out.length} draft(s) for "${k.title}" are ready. QA: ${out.filter((d) => d.qa?.passed).length} passed, ${out.filter((d) => !d.qa?.passed).length} need changes.`); }
    }
    return out;
  }
  private async modelDraft(brand: BrandDto, k: { title: string; idea: string; hook: string | null; format: string; rationale: string | null }, platform: string, agent: 'nia' | 'bobo', wf: string | null, signal?: AbortSignal, avoid?: string) {
    const spec = PLATFORM_SPECS[platform] ?? { caption: 2200, hashtags: 10 };
    const res = await this.gateway.call({ agentId: agent, workflowId: wf, purpose: 'production.draft', json: true, signal, messages: [
      { role: 'system', content: `You are ${agent === 'nia' ? 'Nia, Content and Production' : 'Bobo, Creative and Ideation'} at Foundry. Write ${platform} copy for the concept. Max ${spec.caption} characters, max ${spec.hashtags} hashtags. Tone: ${brand.tone ?? 'on-brand'}. Restrictions: ${brand.restrictions ?? 'none'}. No unverifiable claims (best, #1, healthiest, guaranteed), no promises of virality.${avoid ? ' Write a clearly different alternative to the existing caption.' : ''}\n${this.addendum(agent === 'nia' ? 'content-production' : 'creative-strategy')}\nReturn JSON {"caption":"","script":"","shot_list":[""],"hashtags":["#"],"alt_text":""}` },
      { role: 'user', content: `Brand: ${brand.name}\nConcept: ${k.title}\nIdea: ${k.idea}\nHook: ${k.hook ?? ''}\nFormat: ${k.format}${avoid ? `\nExisting caption: ${avoid}` : ''}` }] });
    const j = parseJson<any>(res.text) as { caption?: string; script?: string; shot_list?: string[]; hashtags?: string[]; alt_text?: string };
    if (!j.caption) throw new Error('no caption');
    return { caption: String(j.caption), script: j.script ? String(j.script) : null, shotList: (j.shot_list ?? []).map(String).slice(0, 12), hashtags: (j.hashtags ?? []).map((h) => (String(h).startsWith('#') ? String(h) : `#${h}`).toLowerCase()).slice(0, 30), altText: j.alt_text ? String(j.alt_text) : null, author: agent as string, method: `model:${res.model}` };
  }
  private templateDraft(brand: BrandDto, k: { title: string; idea: string; hook: string | null; format: string }, platform: string, alt = false) {
    const spec = PLATFORM_SPECS[platform] ?? { caption: 2200, hashtags: 10 };
    const tag = `#${normKey(brand.name).replace(/ /g, '')}`;
    const hook = alt ? `${k.title}.` : (k.hook ?? k.title);
    let caption = alt ? `${hook}\n\n${k.idea.split(/(?<=\.)\s/)[0]}\n\n${tag}` : `${hook}\n\n${k.idea}\n\n${tag}`;
    if (caption.length > spec.caption) caption = `${caption.slice(0, spec.caption - 1)}…`;
    const video = ['short_video', 'video', 'ugc'].includes(k.format);
    return { caption, script: video ? `0–2 s: ${hook}\n2–10 s: ${k.idea}\nEnd: brand sign-off (${brand.name}).` : null, shotList: video ? ['Hook shot (product or face to camera)', 'Context / story beat', 'Product moment', 'Brand end card'] : [], hashtags: [tag], altText: ['image', 'carousel', 'meme'].includes(k.format) ? `${brand.name}: ${k.title}` : null, author: alt ? 'bobo' : 'nia', method: 'template (no model configured)' };
  }
}
const overlapAny = (a: string, b: string) => { const A = new Set(tokens(a)); return tokens(b).some((t) => A.has(t)); };
