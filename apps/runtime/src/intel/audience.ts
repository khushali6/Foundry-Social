import type { AudienceInsightDto, BrandDto, ClaimType, CompetitorDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { CommentService } from './comments.js';
import type { EvidenceService } from './evidence.js';
import type { PerformanceService } from './performance.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';

const conf = (n: number) => +Math.min(0.9, 0.25 + Math.log10(Math.max(1, n)) / 3).toFixed(2);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const LANG: Record<string, string> = { en: 'English', hi: 'Hindi', 'hi-Latn': 'Hinglish / romanised Hindi', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese', it: 'Italian', id: 'Indonesian', ar: 'Arabic', ru: 'Russian', ja: 'Japanese', zh: 'Chinese', ko: 'Korean', th: 'Thai', bn: 'Bengali', ta: 'Tamil', und: 'Undetermined' };

/** Aggregate audience intelligence. Each insight carries its claim type, sample size and the facts/themes it rests on. */
export class AudienceService {
  constructor(private db: DB, private bus: EventBus, private comments: CommentService, private evidence: EvidenceService, private perf: PerformanceService) {}

  private add(brandId: string, runId: string | null, kind: string, statement: string, claimType: ClaimType, confidence: number, sampleSize: number, evidence: { kind: string; id: string; label: string }[]) {
    this.db.prepare('INSERT INTO audience_insights (id,brand_id,run_id,kind,statement,claim_type,confidence,sample_size,evidence,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(newId('aud'), brandId, runId, kind, statement, claimType, confidence, sampleSize, JSON.stringify(evidence), nowIso());
  }
  rebuild(brand: BrandDto, runId: string | null = null): AudienceInsightDto[] {
    const b = brand.id; this.db.prepare('DELETE FROM audience_insights WHERE brand_id=?').run(b);
    if (brand.audience) this.add(b, runId, 'stated_audience', `Target audience (from the brand profile): ${brand.audience}`, 'stated', 0.6, 0, []);
    const s = this.comments.summary(b);
    const cs = this.db.prepare('SELECT id FROM sources WHERE brand_id=? AND url=?').get(b, `foundry://comments/${b}`) as { id: string } | undefined;
    if (s.total) {
      this.add(b, runId, 'sentiment', `${pct(s.positive, s.total)}% of ${s.total} analysed comments read positive, ${pct(s.negative, s.total)}% negative (lexicon-based, approximate).`, 'observed', conf(s.total), s.total, []);
      const langs = s.languages.filter((l) => l.n / s.total >= 0.05).map((l) => `${LANG[l.lang] ?? l.lang} ${pct(l.n, s.total)}%`);
      if (langs.length) this.add(b, runId, 'language', `Comment languages: ${langs.join(', ')} (n=${s.total}).`, 'observed', conf(s.total), s.total, []);
      for (const t of s.themes.slice(0, 6)) {
        let ev: { kind: string; id: string; label: string }[] = [];
        if (cs && t.examples[0]) { const f = this.evidence.addFact({ brandId: b, runId, stage: 'audience_insights', subject: 'audience', predicate: 'discusses', object: t.theme, statement: `${t.count} of ${s.total} comments discuss "${t.theme}".`, claimType: 'observed', confidence: conf(t.count), method: 'comment_clustering', evidence: [{ sourceId: cs.id, excerpt: t.examples[0] }] }); ev = [{ kind: 'fact', id: f.id, label: f.statement }]; }
        this.add(b, runId, 'interest', `${pct(t.count, s.total)}% of comments (${t.count}/${s.total}) discuss "${t.theme}"${t.sentiment > 0.15 ? ', mostly positively' : t.sentiment < -0.15 ? ', mostly negatively' : ''}.`, 'observed', conf(t.count), t.count, ev);
        if (t.questions >= 2) this.add(b, runId, 'question', `Recurring questions about "${t.theme}" (${t.questions} questions) — explanatory content could answer them.`, 'hypothesis', conf(t.questions) * 0.8, t.questions, ev);
        if (t.objections >= 2) this.add(b, runId, 'objection', `Recurring objections around "${t.theme}" (${t.objections} comments) — a risk to address or avoid.`, 'interpretation', conf(t.objections) * 0.8, t.objections, ev);
      }
    }
    const perf = this.perf.summary(b);
    const fm = perf.byFormat.filter((x) => x.n >= 3);
    if (fm.length >= 2) this.add(b, runId, 'format_preference', `Best-performing format so far: ${fm[0].key} (median ${fm[0].medianIndex.toFixed(2)}× baseline, n=${fm[0].n}); weakest: ${fm.at(-1)!.key} (${fm.at(-1)!.medianIndex.toFixed(2)}×, n=${fm.at(-1)!.n}). Correlation, not causation.`, 'interpretation', conf(fm[0].n), fm.reduce((a, x) => a + x.n, 0), []);
    const wd = perf.byWeekday.filter((x) => x.n >= 3); if (wd.length >= 3) this.add(b, runId, 'timing', `Posts on ${wd[0].key} have the highest median engagement index (${wd[0].medianIndex.toFixed(2)}×, n=${wd[0].n}).`, 'interpretation', conf(wd[0].n) * 0.8, wd[0].n, []);
    this.bus.emit({ type: 'intel.updated', payload: { brandId: b, area: 'audience' } });
    return this.list(b);
  }
  list(brandId: string): AudienceInsightDto[] {
    return (this.db.prepare('SELECT * FROM audience_insights WHERE brand_id=? ORDER BY CASE claim_type WHEN \'stated\' THEN 0 WHEN \'observed\' THEN 1 ELSE 2 END, sample_size DESC').all(brandId) as Record<string, any>[])
      .map((r) => ({ id: r.id, brandId: r.brand_id, kind: r.kind, statement: r.statement, claimType: r.claim_type, confidence: r.confidence, sampleSize: r.sample_size, evidence: safeJson(r.evidence, []), createdAt: r.created_at }));
  }
}

/** Competitors: suggestions from research must be confirmed by a human before they are analysed. */
export class CompetitorService {
  constructor(private db: DB, private bus: EventBus) {}
  private dto(r: Record<string, any>): CompetitorDto { return { id: r.id, brandId: r.brand_id, name: r.name, domain: r.domain, status: r.status, source: r.source, rationale: r.rationale, createdAt: r.created_at, facts: r.nfacts ?? 0 }; }
  list(brandId: string, status?: string): CompetitorDto[] {
    return (this.db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM facts f WHERE f.brand_id=c.brand_id AND lower(f.subject)=lower(c.name) AND f.status='grounded') nfacts FROM competitors c WHERE c.brand_id=? ${status ? 'AND c.status=?' : ''} ORDER BY c.status, c.name`).all(...(status ? [brandId, status] : [brandId])) as Record<string, any>[]).map((r) => this.dto(r));
  }
  upsert(brandId: string, i: { name: string; domain?: string | null; status: CompetitorDto['status']; source: string; rationale?: string | null }): CompetitorDto {
    const name = i.name.trim().slice(0, 120); if (!name) throw new FoundryError('bad_request', 'Competitor name is required');
    const domain = i.domain ? i.domain.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase() || null : null;
    const ex = this.db.prepare('SELECT * FROM competitors WHERE brand_id=? AND lower(name)=lower(?)').get(brandId, name) as Record<string, any> | undefined;
    if (ex) {
      // never downgrade a human decision with an automatic suggestion
      const status = i.source === 'user' ? i.status : ex.status;
      this.db.prepare('UPDATE competitors SET domain=COALESCE(?,domain), status=?, rationale=COALESCE(rationale,?), updated_at=? WHERE id=?').run(domain, status, i.rationale ?? null, nowIso(), ex.id);
      return this.list(brandId).find((c) => c.id === ex.id)!;
    }
    const id = newId('cmp'); this.db.prepare('INSERT INTO competitors (id,brand_id,name,domain,status,source,rationale,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, brandId, name, domain, i.status, i.source, i.rationale ?? null, nowIso(), nowIso());
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'competitors' } });
    return this.list(brandId).find((c) => c.id === id)!;
  }
  decide(brandId: string, id: string, status: 'confirmed' | 'rejected', domain?: string | null): CompetitorDto {
    const r = this.db.prepare('SELECT * FROM competitors WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new FoundryError('missing_input', 'Competitor not found');
    this.db.prepare('UPDATE competitors SET status=?, domain=COALESCE(?,domain), updated_at=? WHERE id=?').run(status, domain ? domain.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase() : null, nowIso(), id);
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'competitors' } });
    return this.list(brandId).find((c) => c.id === id)!;
  }
  remove(brandId: string, id: string) { this.db.prepare('DELETE FROM competitors WHERE id=? AND brand_id=?').run(id, brandId); }
}
