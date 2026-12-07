import type { DB } from '../db/database.js';
import type { SettingsService } from './settings.js';
import { newId, nowIso } from '../util/ids.js';

export const monthStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
export interface CapHit { scope: 'project' | 'month'; message: string; spent: number; cap: number; projectId: string | null }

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
    const media = (this.db.prepare('SELECT COALESCE(SUM(est_usd),0) c FROM spend_ledger WHERE ts>=?').get(from) as { c: number }).c;
    return { model: +model.toFixed(4), media: +media.toFixed(4), total: +(model + media).toFixed(4) };
  }
  projectSpend(projectId: string): { model: number; media: number; total: number } {
    const p = this.db.prepare('SELECT workflow_id FROM creative_projects WHERE id=?').get(projectId) as { workflow_id: string | null } | undefined;
    const model = p?.workflow_id ? (this.db.prepare("SELECT COALESCE(SUM(est_cost_usd),0) c FROM usage_records WHERE status='ok' AND workflow_id=?").get(p.workflow_id) as { c: number }).c : 0;
    const media = (this.db.prepare('SELECT COALESCE(SUM(est_usd),0) c FROM spend_ledger WHERE project_id=?').get(projectId) as { c: number }).c;
    return { model: +model.toFixed(4), media: +media.toFixed(4), total: +(model + media).toFixed(4) };
  }
  record(i: { brandId?: string | null; projectId?: string | null; workflowId?: string | null; kind: string; provider: string; estUsd: number; note?: string }) {
    this.db.prepare('INSERT INTO spend_ledger (id,ts,brand_id,project_id,workflow_id,kind,provider,est_usd,note) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(newId('spd'), nowIso(), i.brandId ?? null, i.projectId ?? null, i.workflowId ?? null, i.kind, i.provider, Math.max(0, i.estUsd), i.note ?? null);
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
  summary() {
    const s = this.settings.get(); const m = this.monthSpend();
    const byKind = this.db.prepare('SELECT kind, provider, COUNT(*) n, ROUND(SUM(est_usd),4) usd FROM spend_ledger WHERE ts>=? GROUP BY kind, provider ORDER BY usd DESC').all(monthStart()) as { kind: string; provider: string; n: number; usd: number }[];
    return { since: monthStart(), ...m, monthlyCap: s.monthlyBudgetUsd, defaultProjectCap: s.defaultProjectBudgetUsd, byKind, note: 'Estimates: model calls use the per-token prices you entered for each model; media uses each provider’s rough list price. Your provider’s bill is authoritative.' };
  }
}
