import type { ApprovalDto, LearningDto } from '@ovelle/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ApprovalService } from '../services/approvals.js';
import type { EvidenceService } from './evidence.js';
import type { KnowledgeGraph } from './graph.js';
import { newId, nowIso, safeJson } from '../util/ids.js';
import { OvelleError } from '../errors.js';
import { median } from './text.js';
import { RetentionService, parseCurve } from './retention.js';

type Metrics = Record<string, number>;
export interface PerfFilter { from?: string; to?: string; platform?: string; campaignId?: string }
const engagementOf = (m: Metrics) => (m.likes ?? 0) + (m.comments ?? 0) + (m.shares ?? 0) + (m.saves ?? 0) + (m.reposts ?? 0);
const exposureOf = (m: Metrics) => m.views || m.reach || m.impressions || 0;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Performance & learning. Raw platform metrics are not comparable across platforms or accounts, so every item is normalised against
 * its own account's baseline (median engagement rate of that account's posts). Learnings are statements about observed differences
 * with their sample sizes; changing a brand guideline from a learning always needs an explicit human approval.
 */
export class PerformanceService {
  constructor(private db: DB, private bus: EventBus, private approvals: ApprovalService, private evidence: EvidenceService, private graph: KnowledgeGraph) {
    approvals.onResolved((a) => this.onApproval(a));
  }

  snapshot(brandId: string, itemId: string, metrics: Metrics, source: string) {
    const last = this.db.prepare('SELECT metrics, captured_at FROM performance_snapshots WHERE content_item_id=? ORDER BY captured_at DESC LIMIT 1').get(itemId) as { metrics: string; captured_at: string } | undefined;
    if (last && last.metrics === JSON.stringify(metrics) && Date.now() - Date.parse(last.captured_at) < 6 * 3600_000) return false;
    this.db.prepare('INSERT INTO performance_snapshots (id,brand_id,content_item_id,captured_at,metrics,normalized,source) VALUES (?,?,?,?,?,?,?)').run(newId('perf'), brandId, itemId, nowIso(), JSON.stringify(metrics), '{}', source);
    return true;
  }
  timeline(brandId: string, itemId: string) {
    return (this.db.prepare('SELECT captured_at, metrics FROM performance_snapshots WHERE brand_id=? AND content_item_id=? ORDER BY captured_at').all(brandId, itemId) as { captured_at: string; metrics: string }[]).map((r) => ({ at: r.captured_at, metrics: safeJson<Metrics>(r.metrics, {}) }));
  }

  /** Recompute per-account baselines and every item's normalised metrics. */
  normalize(brandId: string) {
    const items = this.db.prepare('SELECT id, account_id, platform, metrics, retention FROM content_items WHERE brand_id=?').all(brandId) as { id: string; account_id: string | null; platform: string; metrics: string; retention: string | null }[];
    const groups = new Map<string, typeof items>();
    for (const it of items) { const k = it.account_id ?? `platform:${it.platform}`; if (!groups.has(k)) groups.set(k, []); groups.get(k)!.push(it); }
    const upd = this.db.prepare('UPDATE content_items SET normalized=?, updated_at=? WHERE id=?');
    this.db.transaction(() => {
      for (const list of groups.values()) {
        const rows = list.map((it) => { const m = safeJson<Metrics>(it.metrics, {}); const exp = exposureOf(m); const hold = RetentionService.holdOf(m, it.retention ? parseCurve(safeJson(it.retention, null)) : null); return { id: it.id, rate: exp > 0 ? engagementOf(m) / exp : null, views: m.views ?? null, eng: engagementOf(m), hold, share: m.views && m.shares !== undefined ? m.shares / m.views : null }; });
        // Watch time and shares drive short-video reach more than likes: each gets its own index against the same account.
        const holds = rows.map((r) => r.hold).filter((x): x is number => x !== null); const holdBase = holds.length >= 3 ? median(holds) : null;
        const shares = rows.map((r) => r.share).filter((x): x is number => x !== null); const shareBase = shares.length >= 3 ? median(shares) : null;
        const rates = rows.map((r) => r.rate).filter((x): x is number => x !== null);
        const baseline = rates.length >= 3 ? median(rates) : null; const viewsBase = median(rows.map((r) => r.views).filter((x): x is number => x !== null && x > 0));
        const engBase = median(rows.map((r) => r.eng));
        const sorted = [...rates].sort((a, b) => a - b);
        for (const r of rows) {
          const n = {
            engagementRate: r.rate, baselineRate: baseline, sample: rates.length,
            engagementIndex: r.rate !== null && baseline ? +(r.rate / baseline).toFixed(3) : rows.length >= 3 && engBase > 0 ? +(r.eng / engBase).toFixed(3) : null,
            viewsIndex: r.views && viewsBase ? +(r.views / viewsBase).toFixed(3) : null,
            percentile: r.rate !== null && sorted.length >= 3 ? +(sorted.filter((x) => x <= r.rate!).length / sorted.length).toFixed(3) : null,
            holdRate: r.hold !== null ? +r.hold.toFixed(3) : null, holdIndex: r.hold !== null && holdBase ? +(r.hold / holdBase).toFixed(3) : null,
            shareRate: r.share !== null ? +r.share.toFixed(5) : null, shareIndex: r.share !== null && shareBase ? +(r.share / shareBase).toFixed(3) : null,
          };
          upd.run(JSON.stringify(n), nowIso(), r.id);
        }
      }
    })();
  }

  private rowsFor(brandId: string, f: PerfFilter) {
    const w = ['brand_id=?']; const a: unknown[] = [brandId];
    if (f.from) { w.push('published_at>=?'); a.push(f.from); } if (f.to) { w.push('published_at<=?'); a.push(`${f.to}${f.to.length === 10 ? 'T23:59:59Z' : ''}`); }
    if (f.platform) { w.push('platform=?'); a.push(f.platform); } if (f.campaignId) { w.push('campaign_id=?'); a.push(f.campaignId); }
    return this.db.prepare(`SELECT id, platform, kind, caption, url, published_at, metrics, normalized, campaign_id FROM content_items WHERE ${w.join(' AND ')}`).all(...a) as Record<string, any>[];
  }
  /** Totals by publication week. Metrics are per-post cumulative values as last reported by the platform. */
  series(brandId: string, f: PerfFilter = {}) {
    const wk = (iso: string) => { const d = new Date(iso); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day); return d.toISOString().slice(0, 10); };
    const buckets = new Map<string, Record<string, number>>();
    for (const r of this.rowsFor(brandId, f)) { if (!r.published_at) continue; const k = wk(r.published_at); const b = buckets.get(k) ?? { posts: 0 }; b.posts += 1; for (const [m, v] of Object.entries(safeJson<Metrics>(r.metrics, {}))) b[m] = (b[m] ?? 0) + v; buckets.set(k, b); }
    return [...buckets.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([week, v]) => ({ week, ...v }));
  }
  summary(brandId: string, f: PerfFilter = {}) {
    const rows = this.rowsFor(brandId, f)
      .map((r) => ({ id: r.id as string, platform: r.platform as string, kind: r.kind as string, caption: r.caption as string | null, url: r.url as string | null, published_at: r.published_at as string | null, campaign_id: r.campaign_id as string | null, m: safeJson<Metrics>(r.metrics, {}), n: safeJson<Record<string, number | null>>(r.normalized, {}) }));
    const by = (key: (r: (typeof rows)[number]) => string | null) => {
      const g = new Map<string, number[]>(); for (const r of rows) { const k = key(r); const v = r.n.engagementIndex; if (k && typeof v === 'number') { if (!g.has(k)) g.set(k, []); g.get(k)!.push(v); } }
      return [...g.entries()].map(([k, v]) => ({ key: k, n: v.length, medianIndex: +median(v).toFixed(3) })).sort((a, b) => b.medianIndex - a.medianIndex);
    };
    const byKey = (key: (r: (typeof rows)[number]) => string | null, metric: string) => {
      const g = new Map<string, number[]>(); for (const r of rows) { const k = key(r); const v = r.n[metric]; if (k && typeof v === 'number') { if (!g.has(k)) g.set(k, []); g.get(k)!.push(v); } }
      return [...g.entries()].map(([k, v]) => ({ key: k, n: v.length, medianIndex: +median(v).toFixed(3) })).sort((a, b) => b.medianIndex - a.medianIndex);
    };
    const totals = rows.reduce((t, r) => { for (const [k, v] of Object.entries(r.m)) t[k] = (t[k] ?? 0) + v; return t; }, {} as Metrics);
    const reported = rows.reduce((t, r) => { for (const k of Object.keys(r.m)) t[k] = (t[k] ?? 0) + 1; return t; }, {} as Record<string, number>);
    return {
      items: rows.length, totals, reported, byPlatform: by((r) => r.platform), byFormat: by((r) => `${r.kind} · ${r.platform}`), byWeekday: by((r) => (r.published_at ? DAYS[new Date(r.published_at).getUTCDay()] : null)),
      byCampaign: by((r) => r.campaign_id),
      holdByFormat: byKey((r) => `${r.kind} · ${r.platform}`, 'holdIndex'), shareByFormat: byKey((r) => `${r.kind} · ${r.platform}`, 'shareIndex'),
      top: rows.filter((r) => typeof r.n.engagementIndex === 'number').sort((a, b) => (b.n.engagementIndex as number) - (a.n.engagementIndex as number)).slice(0, 10).map((r) => ({ id: r.id, platform: r.platform, kind: r.kind, caption: (r.caption ?? '').slice(0, 140), url: r.url, publishedAt: r.published_at, index: r.n.engagementIndex, metrics: r.m })),
      method: 'Engagement rate = (likes+comments+shares+saves)/(views or reach or impressions). Hold = average watch time ÷ video length; share rate = shares ÷ views. Each index = the item ÷ the median of the same account (needs ≥3 posts). Comparisons are observational, not causal.',
    };
  }

  /** Derive learnings from normalised data (minimum sample sizes enforced) and record them as grounded observations. */
  learn(brandId: string): LearningDto[] {
    const s = this.summary(brandId);
    const out: { statement: string; guideline: string | null; n: number; label: string }[] = [];
    // Minimum samples: fewer than 5 posts per group is noise, not a pattern. Everything here is correlation in the brand's own posts, not cause.
    const MIN_N = 5; const formats = s.byFormat.filter((x) => x.n >= MIN_N);
    for (const fm of formats) {
      if (fm.medianIndex >= 1.2) out.push({ statement: `${fm.key} posts have a median engagement index of ${fm.medianIndex.toFixed(2)}× their account baseline (n=${fm.n}; a correlation, not proof of cause).`, guideline: `Prioritise ${fm.key} where it fits the concept (observed ${fm.medianIndex.toFixed(2)}× baseline, n=${fm.n}).`, n: fm.n, label: fm.key });
      if (fm.medianIndex <= 0.8) out.push({ statement: `${fm.key} posts have a median engagement index of ${fm.medianIndex.toFixed(2)}× their account baseline (n=${fm.n}; a correlation, not proof of cause).`, guideline: `Use ${fm.key} sparingly unless the concept needs it (observed ${fm.medianIndex.toFixed(2)}× baseline, n=${fm.n}).`, n: fm.n, label: fm.key });
    }
    for (const fm of s.holdByFormat.filter((x) => x.n >= MIN_N)) {
      if (fm.medianIndex >= 1.2) out.push({ statement: `${fm.key} posts keep viewers watching ${fm.medianIndex.toFixed(2)}× longer than the account's usual hold (n=${fm.n}; a correlation, not proof of cause).`, guideline: `Favour ${fm.key} when the goal is reach: it holds viewers ${fm.medianIndex.toFixed(2)}× longer (n=${fm.n}).`, n: fm.n, label: `${fm.key} watch time` });
      if (fm.medianIndex <= 0.8) out.push({ statement: `${fm.key} posts lose viewers sooner: ${fm.medianIndex.toFixed(2)}× the account's usual hold (n=${fm.n}; a correlation, not proof of cause).`, guideline: `Tighten ${fm.key} cuts and openings (watch time ${fm.medianIndex.toFixed(2)}× usual, n=${fm.n}).`, n: fm.n, label: `${fm.key} watch time` });
    }
    for (const c of s.byCampaign.filter((x) => x.n >= MIN_N)) {
      const name = (this.db.prepare('SELECT name FROM campaigns WHERE id=?').get(c.key) as { name: string } | undefined)?.name ?? c.key;
      out.push({ statement: `Campaign "${name}" posts have a median engagement index of ${c.medianIndex.toFixed(2)}× baseline (n=${c.n}).`, guideline: null, n: c.n, label: `campaign ${name}` });
    }
    const wd = s.byWeekday.filter((x) => x.n >= MIN_N); if (wd.length >= 3) { const b = wd[0]; if (b.medianIndex >= 1.2) out.push({ statement: `Posts published on ${b.key} have a median engagement index of ${b.medianIndex.toFixed(2)}× baseline (n=${b.n}).`, guideline: null, n: b.n, label: b.key }); }
    if (!out.length) return this.learnings(brandId);
    const lines = out.map((o) => `SUMMARY: ${o.statement}`);
    const src = this.evidence.addSource({ brandId, url: `foundry://performance/${brandId}`, title: 'Normalised performance dataset', kind: 'metrics', fetchedVia: 'computed', status: 'ok', text: `${lines.join('\n')}\n${JSON.stringify(s.byFormat)}` });
    const brandNode = this.graph.upsertNode(brandId, 'brand', (this.db.prepare('SELECT name FROM brands WHERE id=?').get(brandId) as { name: string }).name);
    for (const o of out) {
      if (this.db.prepare("SELECT 1 FROM learnings WHERE brand_id=? AND statement=?").get(brandId, o.statement)) continue;
      const fact = this.evidence.addFact({ brandId, stage: 'performance', subject: o.label, predicate: 'performs', object: o.statement, statement: o.statement, claimType: 'observed', confidence: Math.min(0.9, 0.35 + Math.log10(o.n + 1) / 2), method: 'computed', evidence: [{ sourceId: src.id, excerpt: `SUMMARY: ${o.statement}` }] });
      const fmt = this.graph.upsertNode(brandId, 'format', o.label);
      this.graph.link(brandId, brandNode.id, fmt.id, Number(o.statement.match(/([\d.]+)×/)?.[1] ?? '1') < 1 ? 'underperforms_with' : 'performs_with', { confidence: fact.confidence, method: 'performance_normalisation', evidence: [fact.id] });
      this.db.prepare('INSERT INTO learnings (id,brand_id,statement,claim_type,sample_size,evidence,proposed_guideline,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(newId('lrn'), brandId, o.statement, 'observed', o.n, JSON.stringify([{ kind: 'fact', id: fact.id, label: o.statement }]), o.guideline, 'proposed', nowIso());
    }
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'learnings' } });
    return this.learnings(brandId);
  }
  learnings(brandId: string): LearningDto[] {
    return (this.db.prepare('SELECT * FROM learnings WHERE brand_id=? ORDER BY created_at DESC').all(brandId) as Record<string, any>[]).map((r) => ({ id: r.id, brandId: r.brand_id, statement: r.statement, claimType: r.claim_type, sampleSize: r.sample_size, evidence: safeJson(r.evidence, []), proposedGuideline: r.proposed_guideline, status: r.status, approvalId: r.approval_id, createdAt: r.created_at, decidedAt: r.decided_at }));
  }
  /** Ask the owner to turn a learning into a brand guideline. Nothing changes until the approval is granted. */
  proposeGuideline(brandId: string, learningId: string): LearningDto {
    const l = this.learnings(brandId).find((x) => x.id === learningId); if (!l) throw new OvelleError('missing_input', 'Learning not found');
    if (!l.proposedGuideline) throw new OvelleError('bad_request', 'This learning has no guideline proposal');
    if (l.status !== 'proposed') return l;
    const a = this.approvals.request({ agentId: 'leo', kind: 'escalation', dedupeKey: `guideline:${learningId}`, title: 'Update brand guideline from performance data', description: `${l.statement}\n\nProposed guideline: ${l.proposedGuideline}`, proposedAction: { type: 'intel.guideline', brandId, learningId, guideline: l.proposedGuideline } });
    this.db.prepare("UPDATE learnings SET status='pending_approval', approval_id=? WHERE id=?").run(a.id, learningId);
    return this.learnings(brandId).find((x) => x.id === learningId)!;
  }
  private onApproval(a: ApprovalDto) {
    if ((a.proposedAction as { type?: string }).type !== 'intel.guideline') return;
    const { brandId, learningId, guideline } = a.proposedAction as { brandId: string; learningId: string; guideline: string };
    const l = this.db.prepare('SELECT approval_id, status FROM learnings WHERE id=?').get(learningId) as { approval_id: string; status: string } | undefined;
    if (!l || l.approval_id !== a.id || l.status !== 'pending_approval') return;
    if (a.status === 'approved') {
      this.db.prepare("UPDATE learnings SET status='accepted', decided_at=? WHERE id=?").run(nowIso(), learningId);
      this.db.prepare('INSERT INTO brand_guidelines (id,brand_id,text,origin,learning_id,status,created_at) VALUES (?,?,?,?,?,?,?)').run(newId('gdl'), brandId, guideline, 'learning', learningId, 'active', nowIso());
    } else this.db.prepare("UPDATE learnings SET status='rejected', decided_at=? WHERE id=?").run(nowIso(), learningId);
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'learnings' } });
  }
  guidelines(brandId: string) { return this.db.prepare("SELECT id, text, origin, learning_id learningId, created_at createdAt FROM brand_guidelines WHERE brand_id=? AND status='active' ORDER BY created_at").all(brandId) as { id: string; text: string; origin: string; learningId: string | null; createdAt: string }[]; }
  addGuideline(brandId: string, text: string) { const id = newId('gdl'); this.db.prepare('INSERT INTO brand_guidelines (id,brand_id,text,origin,learning_id,status,created_at) VALUES (?,?,?,?,?,?,?)').run(id, brandId, text.slice(0, 1000), 'user', null, 'active', nowIso()); return this.guidelines(brandId); }
  removeGuideline(brandId: string, id: string) { this.db.prepare("UPDATE brand_guidelines SET status='removed' WHERE id=? AND brand_id=?").run(id, brandId); return this.guidelines(brandId); }
}
