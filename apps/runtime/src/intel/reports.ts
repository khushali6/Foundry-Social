import type { ReportDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { Intel } from './index.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { FoundryError } from '../errors.js';
import { toCsv } from './text.js';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const METHODOLOGY = [
  'Sources are fetched from the brand website, third-party pages found by web search, the brand\'s own authorized social accounts (via Zernio) and files you upload. Fetched text is stored so every quote can be re-checked.',
  'A fact is kept only if its quoted excerpt appears verbatim in its stored source ("grounded"). Ungrounded statements are discarded and counted.',
  'Each statement is labelled: stated (from your brand profile), observed (on a source or measured in data), interpretation, hypothesis or prediction.',
  'Engagement is normalised per account: rate = interactions ÷ exposure; index = rate ÷ that account\'s median rate (≥3 posts). Comparisons are observational, not causal.',
  'Comments are analysed in aggregate with PII redacted; commenters are never profiled individually. Sentiment and language detection are approximate.',
  'Opportunity scores are relative prioritisation aids with a stated confidence; they are not forecasts of reach, sales or virality.',
];

export class ReportService {
  constructor(private db: DB, private intel: Intel) {}
  private dto(r: Record<string, any>): ReportDto { return { id: r.id, brandId: r.brand_id, kind: r.kind, title: r.title, data: safeJson(r.data, {}), createdAt: r.created_at }; }
  list(brandId: string): ReportDto[] { return (this.db.prepare("SELECT id, brand_id, kind, title, created_at, json_object('period', json(json_extract(data,'$.period')), 'author', json_extract(data,'$.author'), 'status', 'final', 'verdict', json_extract(data,'$.coverage.verdict')) data FROM reports WHERE brand_id=? ORDER BY created_at DESC").all(brandId) as Record<string, any>[]).map((r) => this.dto(r)); }
  get(brandId: string, id: string): ReportDto { const r = this.db.prepare('SELECT * FROM reports WHERE id=? AND brand_id=?').get(id, brandId) as Record<string, any> | undefined; if (!r) throw new FoundryError('missing_input', 'Report not found'); return this.dto(r); }
  remove(brandId: string, id: string) { this.db.prepare('DELETE FROM reports WHERE id=? AND brand_id=?').run(id, brandId); }

  /** Freeze the current evidence into a report (so later corrections don't silently rewrite what was shared). */
  generate(brandId: string, kind: 'brand' | 'campaign' | 'performance', refId?: string): ReportDto {
    const i = this.intel; const brand = i.brands.require(brandId);
    const run = i.research.latest(brandId);
    const facts = i.evidence.facts(brandId, { status: 'grounded' }).slice(0, 400);
    const base = { author: 'Mira (with Noah, Ava and Leo)', period: { from: run?.startedAt ?? run?.createdAt ?? null, to: run?.endedAt ?? nowIso() }, brand, generatedAt: nowIso(), methodology: METHODOLOGY, coverage: run?.coverage ?? null, limitations: run?.coverage?.limitations ?? ['No research run yet.'], notAnalyzed: run?.coverage?.notAnalyzed ?? [] };
    let data: Record<string, unknown>; let title: string;
    if (kind === 'campaign') {
      if (!refId) throw new FoundryError('bad_request', 'campaignId required'); const c = i.campaigns.get(brandId, refId);
      const cited = new Set(c.concepts.flatMap((k) => k.evidence.filter((e) => e.kind === 'fact').map((e) => e.id)));
      data = { ...base, campaign: c, drafts: i.production.list(brandId, { campaignId: c.id }), publishing: i.publishing.list(brandId).filter((p) => i.production.list(brandId, { campaignId: c.id }).some((d) => d.id === p.draftId)), facts: facts.filter((f) => cited.has(f.id)), performance: i.perf.summary(brandId) };
      title = `${brand.name} — campaign report: ${c.name}`;
    } else if (kind === 'performance') {
      data = { ...base, performance: i.perf.summary(brandId), learnings: i.perf.learnings(brandId), guidelines: i.perf.guidelines(brandId), audience: i.audience.list(brandId) };
      title = `${brand.name} — performance & learning report`;
    } else {
      data = { ...base, run: run ? { id: run.id, status: run.status, summary: run.summary, stages: run.stages.map((s) => ({ title: s.title, status: s.status, reason: s.reason })) } : null, facts, sources: i.evidence.sources(brandId), competitors: i.competitors.list(brandId), audience: i.audience.list(brandId), comments: i.comments.summary(brandId), graph: i.graph.stats(brandId), opportunities: facts.filter((f) => f.claimType === 'hypothesis') };
      title = `${brand.name} — brand intelligence report`;
    }
    const id = newId('rpt'); this.db.prepare('INSERT INTO reports (id,brand_id,kind,title,data,created_at) VALUES (?,?,?,?,?,?)').run(id, brandId, kind, title, JSON.stringify(data), nowIso());
    return this.get(brandId, id);
  }

  /** Self-contained, print-ready HTML (use the browser's "Save as PDF"). All content is escaped. */
  html(brandId: string, id: string): string {
    const r = this.get(brandId, id); const d = r.data as Record<string, any>;
    const facts = (d.facts ?? []) as any[]; const srcIndex = new Map<string, number>(); const srcs: { url: string; title: string }[] = [];
    const cite = (e: any) => { if (!srcIndex.has(e.sourceId)) { srcIndex.set(e.sourceId, srcs.length + 1); srcs.push({ url: e.sourceUrl, title: e.sourceTitle }); } return srcIndex.get(e.sourceId); };
    const factLi = (f: any) => `<li><span class="tag ${esc(f.claimType)}">${esc(f.claimType)}</span> ${esc(f.statement)} ${f.evidence.filter((e: any) => e.grounded).slice(0, 2).map((e: any) => `<sup>[${cite(e)}]</sup>`).join('')}<div class="q">“${esc(f.evidence.find((e: any) => e.grounded)?.excerpt?.slice(0, 260) ?? '')}”</div></li>`;
    const sec = (t: string, body: string) => (body ? `<section><h2>${esc(t)}</h2>${body}</section>` : '');
    const cov = d.coverage;
    const camp = d.campaign;
    const perf = d.performance;
    const body = [
      sec('Summary', d.run?.summary ? `<pre>${esc(d.run.summary)}</pre>` : ''),
      sec('Coverage', cov ? `<p>Coverage score <b>${Math.round(cov.score * 100)}%</b> · ${cov.sources.ok}/${cov.sources.total} sources fetched · ${cov.facts.grounded} grounded facts · ${cov.facts.ungrounded} discarded as ungrounded.</p><table><tr><th>Stage</th><th>Status</th><th>Note</th></tr>${cov.stages.map((s: any) => `<tr><td>${esc(s.title)}</td><td>${esc(s.status)}</td><td>${esc(s.reason ?? '')}</td></tr>`).join('')}</table>` : ''),
      sec('Campaign', camp ? `<p><b>${esc(camp.name)}</b> — ${esc(camp.objective)}</p>${camp.concepts.map((k: any) => `<div class="card"><h3>${esc(k.title)} <small>${esc(k.status)} · ${k.score.total}/100 · confidence ${esc(k.score.confidence)}</small></h3><p>${esc(k.idea)}</p><table>${k.score.components.map((c: any) => `<tr><td>${esc(c.label)}</td><td>${c.points}/${c.weight}</td><td>${esc(c.explanation)}</td></tr>`).join('')}</table>${k.risks.length ? `<p class="warn">Risks: ${k.risks.map(esc).join('; ')}</p>` : ''}<p class="muted">${esc(k.score.caveat)}</p></div>`).join('')}` : ''),
      sec('Performance', perf ? `<p>${perf.items} posts. ${esc(perf.method)}</p><table><tr><th>Format</th><th>n</th><th>Median index</th></tr>${perf.byFormat.map((x: any) => `<tr><td>${esc(x.key)}</td><td>${x.n}</td><td>${x.medianIndex}</td></tr>`).join('')}</table>` : ''),
      sec('Learnings', (d.learnings ?? []).map((l: any) => `<li>${esc(l.statement)} <small>(${esc(l.status)})</small></li>`).join('') ? `<ul>${(d.learnings ?? []).map((l: any) => `<li>${esc(l.statement)} <small>(${esc(l.status)})</small></li>`).join('')}</ul>` : ''),
      sec('Audience', (d.audience ?? []).length ? `<ul>${d.audience.map((a: any) => `<li><span class="tag ${esc(a.claimType)}">${esc(a.claimType)}</span> ${esc(a.statement)} <small>n=${a.sampleSize}</small></li>`).join('')}</ul>` : ''),
      sec('Competitors', (d.competitors ?? []).length ? `<ul>${d.competitors.map((c: any) => `<li>${esc(c.name)} ${c.domain ? `(${esc(c.domain)})` : ''} — ${esc(c.status)}</li>`).join('')}</ul>` : ''),
      sec('Opportunities (hypotheses)', (d.opportunities ?? []).length ? `<ul>${d.opportunities.map(factLi).join('')}</ul>` : ''),
      sec('Evidence', facts.filter((f) => f.claimType !== 'hypothesis').length ? `<ul>${facts.filter((f) => f.claimType !== 'hypothesis').slice(0, 150).map(factLi).join('')}</ul>` : ''),
      sec('Not analysed', (d.notAnalyzed ?? []).length ? `<ul>${d.notAnalyzed.map((x: string) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''),
      sec('Limitations', `<ul>${(d.limitations ?? []).map((x: string) => `<li>${esc(x)}</li>`).join('')}</ul>`),
      sec('Methodology', `<ol>${(d.methodology ?? []).map((x: string) => `<li>${esc(x)}</li>`).join('')}</ol>`),
      sec('Sources', srcs.length ? `<ol>${srcs.map((s) => `<li>${esc(s.title)} — <span class="u">${esc(s.url)}</span></li>`).join('')}</ol>` : ''),
    ].join('');
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(r.title)}</title><style>
body{font:14px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;color:#1d2430;max-width:860px;margin:32px auto;padding:0 20px}h1{font:600 28px Georgia,serif;margin:0 0 4px}h2{font:600 18px Georgia,serif;border-bottom:1px solid #dde3ea;padding-bottom:4px;margin-top:28px}h3{font-size:15px;margin:6px 0}
table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border-bottom:1px solid #eef1f4;padding:4px 6px;text-align:left;vertical-align:top;font-size:13px}.q{color:#5b6573;font-size:12px;margin:2px 0 8px}.tag{display:inline-block;font-size:10px;text-transform:uppercase;letter-spacing:.04em;padding:1px 6px;border-radius:8px;background:#eef1f4}
.tag.observed{background:#e3f2ea}.tag.stated{background:#e6eefc}.tag.hypothesis{background:#fbf0dc}.tag.interpretation{background:#f1e8fb}.card{border:1px solid #e2e7ee;border-radius:10px;padding:10px 14px;margin:10px 0}.warn{color:#a24a14}.muted,small{color:#6a7482}pre{white-space:pre-wrap;font:13px/1.5 system-ui}.u{word-break:break-all;color:#4a5a70}@media print{body{margin:0}section{break-inside:avoid-page}}
</style></head><body><h1>${esc(r.title)}</h1><p class="muted">Generated ${esc(r.createdAt.slice(0, 16).replace('T', ' '))} UTC by Foundry · evidence frozen at generation time</p>${body}</body></html>`;
  }
  csv(brandId: string, what: 'facts' | 'sources' | 'content' | 'performance' | 'audience'): string {
    const i = this.intel;
    if (what === 'facts') return toCsv(i.evidence.facts(brandId, { limit: 5000 }).map((f) => ({ id: f.id, status: f.status, claim_type: f.claimType, stage: f.stage, subject: f.subject, predicate: f.predicate, statement: f.statement, confidence: f.confidence, method: f.method, excerpt: f.evidence[0]?.excerpt ?? '', source_url: f.evidence[0]?.sourceUrl ?? '', created_at: f.createdAt })));
    if (what === 'sources') return toCsv(i.evidence.sources(brandId).map((s) => ({ id: s.id, url: s.url, title: s.title, kind: s.kind, fetched_via: s.fetchedVia, status: s.status, http_status: s.httpStatus, chars: s.chars, grounded_facts: s.facts, error: s.error, fetched_at: s.fetchedAt })));
    if (what === 'content') return i.social.exportCsv(brandId);
    if (what === 'audience') return toCsv(i.audience.list(brandId).map((a) => ({ kind: a.kind, claim_type: a.claimType, statement: a.statement, confidence: a.confidence, sample_size: a.sampleSize })));
    const s = i.perf.summary(brandId); return toCsv(s.byFormat.map((x) => ({ format: x.key, n: x.n, median_index: x.medianIndex })));
  }
}
