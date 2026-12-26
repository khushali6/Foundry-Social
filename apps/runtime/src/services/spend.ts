import type { DB } from '../db/database.js';
import type { SettingsService } from './settings.js';
import { newId, nowIso } from '../util/ids.js';

export const monthStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
/** project/month: dollar caps · credits: this video's subscription-credit cap · balance: not enough credits left on the provider account. */
export interface CapHit { scope: 'project' | 'month' | 'credits' | 'balance'; message: string; spent: number; cap: number; projectId: string | null; adding?: number }
/** reserved: estimate held before the call · charged: done · released: not charged (refused before acceptance) · unknown: may have been charged. */
export type LedgerStatus = 'reserved' | 'charged' | 'released' | 'unknown';
/** Ledger rows that count towards caps: everything except released reservations. */
const COUNTS = "status IN ('reserved','charged','unknown')";
/** Failure kinds that mean the provider refused the request before doing paid work. */
const NOT_CHARGED_KINDS = new Set(['auth', 'quota', 'rate_limit', 'bad_request', 'context_overflow', 'permission', 'missing_input']);
export function settleFor(e: unknown, o: { submitted?: boolean } = {}): 'released' | 'unknown' {
  const k = (e as { kind?: string })?.kind; const opts = (e as { opts?: { detail?: string; status?: number } })?.opts;
  if (opts?.detail === 'not_charged' || (k && NOT_CHARGED_KINDS.has(k))) return 'released';
  // 503 Service Unavailable on the request itself: the provider turned the call away before doing any work. Once a job id
  // came back (submitted), a later 503 while polling says nothing about the job, so that stays 'unknown'.
  if (o.submitted === false && opts?.status === 503) return 'released';
  return 'unknown'; // network loss, timeout, cancel after sending, server error, bad output: assume it may have been billed
}

/**
 * Estimated spend: text-model calls (usage_records, priced from the model's configured per-token prices) plus media generation
 * (spend_ledger, priced from each adapter's rough estimate). Caps apply per project and per calendar month (UTC). These are
 * estimates for budgeting, not invoices — the provider's own bill is the source of truth.
 */
export class SpendService {
  constructor(private db: DB, private settings: SettingsService) {}
  monthSpend(): { model: number; media: number; total: number } {
    const from = monthStart();
    const model = (this.db.prepare("SELECT COALESCE(SUM(est_cost_usd),0) c FROM usage_records WHERE status='ok' AND ts>=?").get(from) as { c: number }).c;
    const media = (this.db.prepare(`SELECT COALESCE(SUM(est_usd),0) c FROM spend_ledger WHERE ts>=? AND ${COUNTS}`).get(from) as { c: number }).c;
    return { model: +model.toFixed(4), media: +media.toFixed(4), total: +(model + media).toFixed(4) };
  }
  projectSpend(projectId: string): { model: number; media: number; total: number } {
    const p = this.db.prepare('SELECT workflow_id FROM creative_projects WHERE id=?').get(projectId) as { workflow_id: string | null } | undefined;
    const model = p?.workflow_id ? (this.db.prepare("SELECT COALESCE(SUM(est_cost_usd),0) c FROM usage_records WHERE status='ok' AND workflow_id=?").get(p.workflow_id) as { c: number }).c : 0;
    const media = (this.db.prepare(`SELECT COALESCE(SUM(est_usd),0) c FROM spend_ledger WHERE project_id=? AND ${COUNTS}`).get(projectId) as { c: number }).c;
    return { model: +model.toFixed(4), media: +media.toFixed(4), total: +(model + media).toFixed(4) };
  }
  /** Subscription credits held or spent by this project (reserved, charged or possibly charged). */
  projectCredits(projectId: string): number {
    return (this.db.prepare(`SELECT COALESCE(SUM(credits),0) c FROM spend_ledger WHERE project_id=? AND ${COUNTS}`).get(projectId) as { c: number }).c;
  }
  record(i: { brandId?: string | null; projectId?: string | null; workflowId?: string | null; kind: string; provider: string; estUsd: number; note?: string }) {
    this.db.prepare('INSERT INTO spend_ledger (id,ts,brand_id,project_id,workflow_id,kind,provider,est_usd,note) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('spd'), nowIso(), i.brandId ?? null, i.projectId ?? null, i.workflowId ?? null, i.kind, i.provider, Math.max(0, i.estUsd), i.note ?? null);
  }
  /**
   * Check the caps and hold the estimate in one synchronous transaction, so two slots or two projects can never both pass the
   * check for the same remaining budget. Returns the cap that would be crossed (nothing is held) or the reservation id.
   * A provider billed in subscription credits also passes `credits`: it must fit the account's last known balance and this
   * video's credit cap (if set); the dollar caps still apply to everything.
   */
  reserve(i: { brandId?: string | null; projectId: string; workflowId?: string | null; kind: string; provider: string; estUsd: number; slot: string; attempt: number; note?: string; credits?: number | null; creditCap?: number | null; creditBalance?: number | null }): { cap: CapHit } | { id: string } {
    return this.db.transaction(() => {
      const credits = i.credits != null && Number.isFinite(i.credits) ? Math.max(0, i.credits) : null;
      if (credits != null && i.creditBalance != null && credits > i.creditBalance + 1e-9)
        return { cap: { scope: 'balance' as const, projectId: i.projectId, spent: 0, cap: i.creditBalance, adding: credits, message: `Not enough Higgsfield credits: this step needs about ${Math.ceil(credits)} and your account has ${Math.floor(i.creditBalance)}` } };
      if (credits != null && i.creditCap != null) {
        const spent = this.projectCredits(i.projectId);
        if (spent + credits > i.creditCap + 1e-9) return { cap: { scope: 'credits' as const, projectId: i.projectId, spent, cap: i.creditCap, adding: credits, message: `Credit cap reached: about ${Math.ceil(spent)} Higgsfield credits used and the next step would add ~${Math.ceil(credits)}, cap ${i.creditCap}` } };
      }
      // Providers sometimes bill above their estimate, so a step must fit under the cap with a safety margin (25% by default,
      // OVELLE_SPEND_MARGIN), while only the estimate itself is held.
      const margin = 1 + Math.min(1, Math.max(0, Number(process.env.OVELLE_SPEND_MARGIN ?? 0.25) || 0));
      const cap = this.check({ projectId: i.projectId, adding: i.estUsd * margin }); if (cap) return { cap };
      const id = newId('spd');
      this.db.prepare("INSERT INTO spend_ledger (id,ts,brand_id,project_id,workflow_id,kind,provider,est_usd,note,status,slot,attempt,updated_at,credits) VALUES (?,?,?,?,?,?,?,?,?,'reserved',?,?,?,?)")
        .run(id, nowIso(), i.brandId ?? null, i.projectId, i.workflowId ?? null, i.kind, i.provider, Math.max(0, i.estUsd), i.note ?? null, i.slot, i.attempt, nowIso(), credits);
      return { id };
    })();
  }
  settle(id: string, status: Exclude<LedgerStatus, 'reserved'>, o: { requestId?: string | null; note?: string; credits?: number | null } = {}) {
    const cr = o.credits != null && Number.isFinite(o.credits) && o.credits >= 0 ? o.credits : null; // the real credit cost, when the provider told us
    this.db.prepare('UPDATE spend_ledger SET status=?, request_id=COALESCE(?,request_id), note=COALESCE(?,note), credits=COALESCE(?,credits), updated_at=? WHERE id=?').run(status, o.requestId ?? null, o.note ?? null, cr, nowIso(), id);
  }
  /** Store the provider's job id on a reservation as soon as it is known (used to resume instead of paying again). */
  attachRequest(id: string, requestId: string) { this.db.prepare('UPDATE spend_ledger SET request_id=?, updated_at=? WHERE id=?').run(requestId, nowIso(), id); }
  /** The open (reserved or unknown) reservation of a slot, if an earlier run left one. */
  open(projectId: string, slot: string): { id: string; status: LedgerStatus; provider: string; estUsd: number; requestId: string | null; attempt: number } | null {
    const r = this.db.prepare("SELECT id, status, provider, est_usd, request_id, attempt FROM spend_ledger WHERE project_id=? AND slot=? AND status IN ('reserved','unknown') ORDER BY ts DESC LIMIT 1").get(projectId, slot) as { id: string; status: LedgerStatus; provider: string; est_usd: number; request_id: string | null; attempt: number } | undefined;
    return r ? { id: r.id, status: r.status, provider: r.provider, estUsd: r.est_usd, requestId: r.request_id, attempt: r.attempt ?? 1 } : null;
  }
  ledger(projectId: string) {
    return (this.db.prepare('SELECT id, ts, kind, provider, est_usd, credits, status, slot, attempt, request_id, note FROM spend_ledger WHERE project_id=? ORDER BY ts').all(projectId) as Record<string, any>[])
      .map((r) => ({ id: r.id, ts: r.ts, kind: r.kind, provider: r.provider, estUsd: r.est_usd, credits: (r.credits as number | null) ?? null, status: r.status as LedgerStatus, slot: r.slot, attempt: r.attempt, requestId: r.request_id, note: r.note }));
  }
  /** The cap that spending `adding` more would cross (or that is already reached), or null. */
  check(o: { workflowId?: string | null; projectId?: string | null; adding?: number }): CapHit | null {
    const add = o.adding ?? 0; const s = this.settings.get();
    const proj = o.projectId ? this.db.prepare('SELECT id, budget_usd FROM creative_projects WHERE id=?').get(o.projectId) as { id: string; budget_usd: number | null } | undefined
      : o.workflowId ? this.db.prepare('SELECT id, budget_usd FROM creative_projects WHERE workflow_id=?').get(o.workflowId) as { id: string; budget_usd: number | null } | undefined : undefined;
    if (proj?.budget_usd) {
      const spent = this.projectSpend(proj.id).total;
      if (spent + add > proj.budget_usd + 1e-9) return { scope: 'project', projectId: proj.id, spent, cap: proj.budget_usd, message: `Project budget reached: about $${spent.toFixed(2)} spent${add ? ` and the next step would add ~$${add.toFixed(2)}` : ''}, cap $${proj.budget_usd.toFixed(2)}` };
    }
    if (s.monthlyBudgetUsd) {
      const spent = this.monthSpend().total;
      if (spent + add > s.monthlyBudgetUsd + 1e-9) return { scope: 'month', projectId: proj?.id ?? null, spent, cap: s.monthlyBudgetUsd, message: `Monthly budget reached: about $${spent.toFixed(2)} spent this month${add ? ` and the next step would add ~$${add.toFixed(2)}` : ''}, cap $${s.monthlyBudgetUsd.toFixed(2)}` };
    }
    return null;
  }
  /** Every ledger line of one project (read-only): what was reserved, charged, released or may have been charged, with credits. */
  forProject(projectId: string) {
    return this.db.prepare('SELECT ts, slot, kind, provider, status, est_usd estUsd, credits, attempt, request_id requestId, note FROM spend_ledger WHERE project_id=? ORDER BY ts').all(projectId);
  }
  summary() {
    const s = this.settings.get(); const m = this.monthSpend();
    const byKind = this.db.prepare(`SELECT kind, provider, COUNT(*) n, ROUND(SUM(est_usd),4) usd FROM spend_ledger WHERE ts>=? AND ${COUNTS} GROUP BY kind, provider ORDER BY usd DESC`).all(monthStart()) as { kind: string; provider: string; n: number; usd: number }[];
    return { since: monthStart(), ...m, monthlyCap: s.monthlyBudgetUsd, defaultProjectCap: s.defaultProjectBudgetUsd, byKind, note: 'Estimates: model calls use the per-token prices you entered for each model; media uses each provider’s rough list price. Your provider’s bill is authoritative.' };
  }
}
