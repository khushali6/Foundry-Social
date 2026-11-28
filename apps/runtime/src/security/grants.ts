import type { DB } from '../db/database.js';
import { nowIso, safeJson } from '../util/ids.js';

/** A task's scoped identity: exactly which tools/capabilities/domains this one run may use, and until when. Issued per session, revoked when it ends or on the kill switch. */
export interface TaskGrant { sessionId: string; taskId: string; agentId: string; tools: string[]; capabilities: string[]; allowedDomains: string[] | null; issuedAt: string; expiresAt: string; revoked: boolean }

export class GrantService {
  constructor(private db: DB) {}
  issue(g: Omit<TaskGrant, 'issuedAt' | 'revoked' | 'expiresAt'> & { ttlMs: number }): TaskGrant {
    const grant: TaskGrant = { sessionId: g.sessionId, taskId: g.taskId, agentId: g.agentId, tools: g.tools, capabilities: g.capabilities, allowedDomains: g.allowedDomains, issuedAt: nowIso(), expiresAt: new Date(Date.now() + g.ttlMs).toISOString(), revoked: false };
    this.db.prepare('UPDATE harness_sessions SET grant=? WHERE id=?').run(JSON.stringify(grant), g.sessionId);
    return grant;
  }
  get(sessionId: string): TaskGrant | null { const r = this.db.prepare('SELECT grant FROM harness_sessions WHERE id=?').get(sessionId) as { grant: string | null } | undefined; return r?.grant ? safeJson<TaskGrant | null>(r.grant, null) : null; }
  /** null = valid; otherwise the reason it is not. */
  invalidReason(sessionId: string): string | null {
    const g = this.get(sessionId);
    if (!g) return 'no task grant exists for this session';
    if (g.revoked) return 'the task grant was revoked';
    if (Date.parse(g.expiresAt) < Date.now()) return 'the task grant expired';
    return null;
  }
  revoke(sessionId: string) { const g = this.get(sessionId); if (g && !g.revoked) this.db.prepare('UPDATE harness_sessions SET grant=? WHERE id=?').run(JSON.stringify({ ...g, revoked: true }), sessionId); }
  revokeAll(): number { let n = 0; for (const r of this.db.prepare("SELECT id FROM harness_sessions WHERE status='running'").all() as { id: string }[]) { this.revoke(r.id); n++; } return n; }
}
