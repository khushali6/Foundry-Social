import type { DB } from '../db/database.js';
import { newId, nowIso } from '../util/ids.js';
import { redact } from '../security/redact.js';

export class AuditLog {
  constructor(private db: DB) {}
  log(actor: string, action: string, target: string | null = null, detail: Record<string, unknown> = {}) {
    this.db.prepare('INSERT INTO audit_logs (id,ts,actor,action,target,detail) VALUES (?,?,?,?,?,?)').run(newId('aud'), nowIso(), actor, action, target, redact(JSON.stringify(detail)));
  }
  list(limit = 200) { return this.db.prepare('SELECT * FROM audit_logs ORDER BY ts DESC LIMIT ?').all(limit); }
}
