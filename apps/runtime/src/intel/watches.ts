import type { WatchDto } from '@foundry/shared';
import type { DB } from '../db/database.js';
import type { EventBus } from '../events/eventBus.js';
import type { ResearchEngine } from './research.js';
import { newId, nowIso } from '../util/ids.js';
import { FoundryError } from '../errors.js';

/** Which research stages each watch re-runs. Trends needs web search; competitor watch needs confirmed competitors with a website. */
export const WATCH_STAGES: Record<WatchDto['kind'], string[]> = { trends: ['trends'], competitors: ['competitor_analysis'] };
const RETRY_BUSY_MS = 60 * 60_000;

/**
 * Scheduled research: a per-brand "watch" re-runs the trends stage (dated, linked findings only) or the competitor analysis stage on a
 * fixed interval. Each run is a normal research run with its evidence, so nothing reaches ideas without a source. A watch never starts a
 * run while another is in progress for the brand; it tries again an hour later.
 */
export class WatchService {
  constructor(private db: DB, private bus: EventBus, private research: Pick<ResearchEngine, 'start' | 'get'>) {}
  private dto(r: Record<string, any>): WatchDto {
    let status: string | null = null; let summary = r.last_summary as string | null;
    if (r.last_run_id) try { const run = this.research.get(r.last_run_id); status = run.status; const st = run.stages.find((s) => WATCH_STAGES[r.kind as WatchDto['kind']].includes(s.key)); if (st && ['completed', 'skipped', 'failed', 'blocked', 'needs_input'].includes(st.status)) { const n = Number((st.detail as { facts?: number }).facts ?? 0); summary = `${st.title}: ${st.status}${st.reason ? ` — ${st.reason}` : ''}${n ? ` · ${n} fact(s)` : ''}`; } } catch { status = 'missing'; }
    return { id: r.id, brandId: r.brand_id, kind: r.kind, everyHours: r.every_hours, enabled: !!r.enabled, nextRunAt: r.next_run_at, lastRunAt: r.last_run_at, lastRunId: r.last_run_id, lastRunStatus: status, lastSummary: summary, createdAt: r.created_at };
  }
  list(brandId: string): WatchDto[] { return (this.db.prepare('SELECT * FROM watches WHERE brand_id=? ORDER BY kind').all(brandId) as Record<string, any>[]).map((r) => this.dto(r)); }
  /** Create or update the brand's watch of this kind. */
  set(brandId: string, kind: string, i: { everyHours?: number; enabled?: boolean }): WatchDto {
    if (!(kind in WATCH_STAGES)) throw new FoundryError('bad_request', 'Watch kind must be "trends" or "competitors"');
    const every = Math.round(i.everyHours ?? 168); if (every < 6 || every > 24 * 31) throw new FoundryError('bad_request', 'Run every 6 hours to 31 days');
    const ex = this.db.prepare('SELECT * FROM watches WHERE brand_id=? AND kind=?').get(brandId, kind) as Record<string, any> | undefined;
    const enabled = i.enabled ?? true;
    if (ex) this.db.prepare('UPDATE watches SET every_hours=?, enabled=?, next_run_at=? WHERE id=?').run(every, enabled ? 1 : 0, ex.last_run_at ? new Date(Date.parse(ex.last_run_at) + every * 3600_000).toISOString() : nowIso(), ex.id);
    else this.db.prepare('INSERT INTO watches (id,brand_id,kind,every_hours,enabled,next_run_at,created_at) VALUES (?,?,?,?,?,?,?)').run(newId('wat'), brandId, kind, every, enabled ? 1 : 0, nowIso(), nowIso());
    this.bus.emit({ type: 'intel.updated', payload: { brandId, area: 'watches' } });
    return this.list(brandId).find((w) => w.kind === kind)!;
  }
  remove(brandId: string, id: string) { this.db.prepare('DELETE FROM watches WHERE id=? AND brand_id=?').run(id, brandId); }
  /** Start every due watch. Returns what happened to each (for tests and the log). */
  tick(now = Date.now()): { id: string; started?: string; deferred?: string }[] {
    const due = this.db.prepare('SELECT * FROM watches WHERE enabled=1 AND next_run_at<=?').all(new Date(now).toISOString()) as Record<string, any>[];
    const out: { id: string; started?: string; deferred?: string }[] = [];
    for (const w of due) {
      try {
        const run = this.research.start(w.brand_id, { stages: WATCH_STAGES[w.kind as WatchDto['kind']], objective: w.kind === 'trends' ? 'Scheduled trend watch: dated, sourced trends relevant to the brand' : 'Scheduled competitor watch: what confirmed competitors changed on their websites' });
        this.db.prepare('UPDATE watches SET last_run_at=?, last_run_id=?, next_run_at=?, last_summary=? WHERE id=?').run(new Date(now).toISOString(), run.id, new Date(now + w.every_hours * 3600_000).toISOString(), 'Started', w.id);
        out.push({ id: w.id, started: run.id });
      } catch (e) {
        const msg = (e as Error).message.slice(0, 300);
        this.db.prepare('UPDATE watches SET next_run_at=?, last_summary=? WHERE id=?').run(new Date(now + RETRY_BUSY_MS).toISOString(), `Deferred: ${msg}`, w.id);
        out.push({ id: w.id, deferred: msg });
      }
      this.bus.emit({ type: 'intel.updated', payload: { brandId: w.brand_id, area: 'watches' } });
    }
    return out;
  }
}
