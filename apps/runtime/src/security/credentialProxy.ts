import type { DB } from '../db/database.js';
import type { RuntimeConfig } from '../config.js';
import { FoundryError } from '../errors.js';
import { newId, nowIso } from '../util/ids.js';
import type { Mailer } from '../tools/mailer.js';
import type { SearchResult, SearchService } from '../tools/search.js';
import type { ToolAuth } from '../tools/types.js';
import type { GrantService } from './grants.js';
import type { SecurityService } from './guard.js';

/**
 * Secrets (SMTP password, search API keys) live only here. Tools and models receive *operations* ("send this mail", "run this search"),
 * authorised against the calling task's grant — never the credential. Every use is recorded (capability, task, tool, outcome; never the secret).
 * NOTE: this is an in-process boundary: it keeps secrets out of prompts, tool code, traces and logs. It is not an OS-level sandbox.
 */
export class CredentialProxy {
  constructor(private db: DB, private cfg: RuntimeConfig, private mailer: Mailer, private search: SearchService, private grants: GrantService, private security: SecurityService) {}
  private authorize(a: ToolAuth, capability: string) {
    const log = (outcome: string, detail?: string) => this.db.prepare('INSERT INTO credential_use (id,ts,capability,task_id,agent_id,tool,outcome,detail) VALUES (?,?,?,?,?,?,?,?)').run(newId('cus'), nowIso(), capability, a.taskId, a.agentId, a.tool, outcome, detail ?? null);
    if (this.security.isKilled()) { log('denied', 'kill switch'); throw new FoundryError('permission', 'Credential use blocked: kill switch engaged'); }
    if (a.sessionId) {
      const bad = this.grants.invalidReason(a.sessionId); const g = this.grants.get(a.sessionId);
      if (bad || !g?.capabilities.includes(capability)) { log('denied', bad ?? 'capability not in grant'); this.security.record('credential_denied', 'warn', { capability, tool: a.tool, reason: bad ?? 'capability not in grant' }, { agentId: a.agentId, taskId: a.taskId }); throw new FoundryError('permission', `Credential capability "${capability}" is not granted to this task${bad ? ` (${bad})` : ''}`); }
    }
    log('granted');
  }
  async web(a: ToolAuth, query: string, max: number, signal?: AbortSignal): Promise<SearchResult[]> { this.authorize(a, 'search'); return this.search.search(query, max, signal); }
  async sendMail(a: ToolAuth, msg: { to: string; subject: string; text: string }): Promise<{ messageId: string }> {
    this.authorize(a, 'smtp.send');
    return this.mailer.send({ from: this.fromAddress(), ...msg });
  }
  fromAddress: () => string = () => 'foundry@localhost';
  uses(limit = 100) { return this.db.prepare('SELECT * FROM credential_use ORDER BY ts DESC LIMIT ?').all(limit); }
}
