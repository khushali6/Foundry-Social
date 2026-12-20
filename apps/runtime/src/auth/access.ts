import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

/**
 * Cohort access for a shared server. A fixed number of people (default 20) may use Ovelle at a time. Everyone else who signs in
 * lands on a waiting list, in order. The operator admits the next batch (or one person); each admitted person gets a window of
 * days (default 7). When the window ends, access stops and the slot is free for the next batch. Waiting and expired people get
 * no workspace at all: nothing of theirs is opened, so they use no server resources.
 *
 * Kept in its own small database (`access.db` in the data directory), separate from every user's private workspace, and holds
 * only: the sign-in id, an optional email from the sign-in token, the status and the dates. Nothing a person made is stored here.
 */
export type AccessStatus = 'waiting' | 'active' | 'expired' | 'revoked';
export interface AccessState { status: AccessStatus; position: number | null; waiting: number; slotsTotal: number; slotsFree: number; admittedAt: string | null; expiresAt: string | null; daysLeft: number | null; batch: number | null }
export interface AccessRow { userId: string; email: string | null; status: AccessStatus; requestedAt: string; admittedAt: string | null; expiresAt: string | null; batch: number | null }

export interface AccessOptions { slots: number; days: number; admins: string[] }
export function accessOptionsFromEnv(env: NodeJS.ProcessEnv = process.env): AccessOptions | null {
  if (env.OVELLE_ACCESS_CONTROL !== '1') return null;
  const int = (v: string | undefined, d: number, lo: number, hi: number) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
  return { slots: int(env.OVELLE_ACCESS_SLOTS, 20, 1, 100_000), days: int(env.OVELLE_ACCESS_DAYS, 7, 1, 365), admins: (env.OVELLE_ADMIN_USERS ?? '').split(',').map((s) => s.trim()).filter(Boolean) };
}

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();

export class AccessStore {
  private db: Database.Database;
  constructor(file: string, readonly opts: AccessOptions, private now: () => number = Date.now) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new Database(file); this.db.pragma('journal_mode = WAL'); this.db.pragma('busy_timeout = 5000');
    this.db.exec(`CREATE TABLE IF NOT EXISTS access_members (
      user_id TEXT PRIMARY KEY, email TEXT, status TEXT NOT NULL CHECK (status IN ('waiting','active','expired','revoked')),
      requested_at TEXT NOT NULL, admitted_at TEXT, expires_at TEXT, batch INTEGER);
      CREATE INDEX IF NOT EXISTS idx_access_status ON access_members(status, requested_at);`);
  }
  close() { this.db.close(); }
  isAdmin(userId: string) { return this.opts.admins.includes(userId); }

  /** Moves everyone whose window has ended to "expired". Called before every decision, so no timer is needed. */
  private sweep() { this.db.prepare(`UPDATE access_members SET status='expired' WHERE status='active' AND expires_at <= ?`).run(iso(this.now())); }
  private activeCount() { return (this.db.prepare(`SELECT COUNT(*) n FROM access_members WHERE status='active'`).get() as { n: number }).n; }
  private waitingCount() { return (this.db.prepare(`SELECT COUNT(*) n FROM access_members WHERE status='waiting'`).get() as { n: number }).n; }

  /** First sight of a signed-in person puts them on the waiting list. Returns their state. */
  touch(userId: string, email?: string | null): AccessState {
    this.sweep();
    this.db.prepare(`INSERT INTO access_members (user_id,email,status,requested_at) VALUES (?,?, 'waiting', ?) ON CONFLICT(user_id) DO NOTHING`).run(userId, email?.slice(0, 200) ?? null, iso(this.now()));
    return this.state(userId);
  }
  state(userId: string): AccessState {
    this.sweep();
    const r = this.db.prepare(`SELECT * FROM access_members WHERE user_id=?`).get(userId) as Record<string, any> | undefined;
    const active = this.activeCount(); const waiting = this.waitingCount();
    const base = { waiting, slotsTotal: this.opts.slots, slotsFree: Math.max(0, this.opts.slots - active) };
    if (!r) return { status: 'waiting', position: waiting + 1, ...base, admittedAt: null, expiresAt: null, daysLeft: null, batch: null };
    const position = r.status === 'waiting' ? (this.db.prepare(`SELECT COUNT(*) n FROM access_members WHERE status='waiting' AND (requested_at < ? OR (requested_at = ? AND user_id <= ?))`).get(r.requested_at, r.requested_at, userId) as { n: number }).n : null;
    const daysLeft = r.status === 'active' && r.expires_at ? Math.max(0, Math.ceil((Date.parse(r.expires_at) - this.now()) / DAY)) : null;
    return { status: r.status, position, ...base, admittedAt: r.admitted_at, expiresAt: r.expires_at, daysLeft, batch: r.batch };
  }
  /** May this person use the app right now? Admins always may. */
  allowed(userId: string): boolean { return this.isAdmin(userId) || this.state(userId).status === 'active'; }

  /** Admits the oldest waiting people, never beyond the free slots. Returns who was admitted. */
  admitNext(count?: number): { batch: number; admitted: string[]; slotsFree: number } {
    return this.db.transaction(() => {
      this.sweep();
      const free = Math.max(0, this.opts.slots - this.activeCount());
      const n = Math.max(0, Math.min(free, count === undefined ? free : Math.floor(count)));
      const batch = ((this.db.prepare(`SELECT MAX(batch) b FROM access_members`).get() as { b: number | null }).b ?? 0) + 1;
      const ids = (this.db.prepare(`SELECT user_id FROM access_members WHERE status='waiting' ORDER BY requested_at, user_id LIMIT ?`).all(n) as { user_id: string }[]).map((x) => x.user_id);
      const at = this.now(); const upd = this.db.prepare(`UPDATE access_members SET status='active', admitted_at=?, expires_at=?, batch=? WHERE user_id=? AND status='waiting'`);
      for (const id of ids) upd.run(iso(at), iso(at + this.opts.days * DAY), batch, id);
      return { batch, admitted: ids, slotsFree: free - ids.length };
    })();
  }
  /** Admit one named person (still within the slot limit). */
  admit(userId: string): boolean {
    return this.db.transaction(() => {
      this.sweep();
      if (this.activeCount() >= this.opts.slots) return false;
      const at = this.now();
      this.db.prepare(`INSERT INTO access_members (user_id,status,requested_at,admitted_at,expires_at,batch) VALUES (?, 'active', ?, ?, ?, NULL)
        ON CONFLICT(user_id) DO UPDATE SET status='active', admitted_at=excluded.admitted_at, expires_at=excluded.expires_at WHERE access_members.status <> 'active'`).run(userId, iso(at), iso(at), iso(at + this.opts.days * DAY));
      return true;
    })();
  }
  revoke(userId: string): boolean { return this.db.prepare(`UPDATE access_members SET status='revoked' WHERE user_id=? AND status IN ('active','waiting')`).run(userId).changes > 0; }
  /** Sets an active person's window to end `days` days from now (to give more time, or to shorten it). */
  extend(userId: string, days: number): boolean {
    const d = Math.floor(days); if (!(d >= 1 && d <= 365)) return false; this.sweep();
    return this.db.prepare(`UPDATE access_members SET expires_at = ? WHERE user_id=? AND status='active'`).run(iso(this.now() + d * DAY), userId).changes > 0;
  }
  list(): { slotsTotal: number; slotsFree: number; days: number; members: AccessRow[] } {
    this.sweep();
    const members = (this.db.prepare(`SELECT * FROM access_members ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END, requested_at`).all() as Record<string, any>[])
      .map((r) => ({ userId: r.user_id, email: r.email, status: r.status, requestedAt: r.requested_at, admittedAt: r.admitted_at, expiresAt: r.expires_at, batch: r.batch }));
    return { slotsTotal: this.opts.slots, slotsFree: Math.max(0, this.opts.slots - this.activeCount()), days: this.opts.days, members };
  }
}
