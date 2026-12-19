import type { DB } from '../db/database.js';
import type { SecretBox } from '../security/crypto.js';
import type { AuditLog } from './audit.js';
import type { TokenSource } from '../media/higgsfieldMcp.js';
import { HiggsfieldError } from '../media/higgsfieldMcp.js';
import { nowIso } from '../util/ids.js';
import { OvelleError } from '../errors.js';

/**
 * The hosted user's own Higgsfield sign-in. Tokens are encrypted at rest (the same AES-256-GCM box as every credential), live
 * in that user's own database (so one user's tokens are never in another's), and are never returned, logged or audited.
 * Only these Higgsfield addresses are ever used for sign-in endpoints.
 */
const okHost = (h: string) => h === 'higgsfield.ai' || h.endsWith('.higgsfield.ai');
export function checkEndpoint(url: string, what: string): string {
  let u: URL; try { u = new URL(url); } catch { throw new OvelleError('bad_request', `${what} is not a valid address`); }
  if (u.protocol !== 'https:' || u.username || u.password || !okHost(u.hostname)) throw new OvelleError('bad_request', `${what} must be an https address on higgsfield.ai`);
  return u.toString();
}

export interface HfSignIn { accessToken: string; refreshToken: string | null; expiresIn: number; clientId: string; tokenEndpoint: string; revocationEndpoint: string | null }
export interface HfAccountStatus { connected: boolean; workspaceId: string | null; connectedAt: string | null }
type Row = { ciphertext: string; iv: string; tag: string; client_id: string; token_endpoint: string; revocation_endpoint: string | null; expires_at: string; hf_workspace_id: string | null; connected_at: string };

export class HiggsfieldAccount implements TokenSource {
  private inflight: Promise<string> | null = null;
  constructor(private db: DB, private box: SecretBox, private audit: AuditLog, private fetchImpl: typeof fetch = fetch, private now: () => number = Date.now) {}

  private row(): Row | undefined { return this.db.prepare('SELECT * FROM higgsfield_account WHERE id=1').get() as Row | undefined; }
  private secrets(r: Row): { access: string; refresh: string | null } | null { try { return JSON.parse(this.box.decrypt(r)); } catch { return null; } }

  status(): HfAccountStatus { const r = this.row(); return { connected: !!r, workspaceId: r?.hf_workspace_id ?? null, connectedAt: r?.connected_at ?? null }; }

  save(s: HfSignIn) {
    const tokenEndpoint = checkEndpoint(s.tokenEndpoint, 'The token address'); const rev = s.revocationEndpoint ? checkEndpoint(s.revocationEndpoint, 'The revocation address') : null;
    if (!s.accessToken) throw new OvelleError('bad_request', 'Higgsfield sent no access token');
    const enc = this.box.encrypt(JSON.stringify({ access: s.accessToken, refresh: s.refreshToken }));
    const t = nowIso(); const exp = new Date(this.now() + Math.max(60, s.expiresIn) * 1000).toISOString();
    this.db.prepare(`INSERT INTO higgsfield_account (id,ciphertext,iv,tag,client_id,token_endpoint,revocation_endpoint,expires_at,hf_workspace_id,connected_at,updated_at) VALUES (1,?,?,?,?,?,?,?,NULL,?,?)
      ON CONFLICT(id) DO UPDATE SET ciphertext=excluded.ciphertext,iv=excluded.iv,tag=excluded.tag,client_id=excluded.client_id,token_endpoint=excluded.token_endpoint,revocation_endpoint=excluded.revocation_endpoint,expires_at=excluded.expires_at,hf_workspace_id=NULL,connected_at=excluded.connected_at,updated_at=excluded.updated_at`)
      .run(enc.ciphertext, enc.iv, enc.tag, s.clientId, tokenEndpoint, rev, exp, t, t);
    this.audit.log('user', 'higgsfield.connect', null, {});
  }

  setWorkspace(id: string | null) { this.db.prepare('UPDATE higgsfield_account SET hf_workspace_id=?, updated_at=? WHERE id=1').run(id, nowIso()); }

  /** A token that is good for at least another minute; refreshed first when it is not. Concurrent callers share one refresh. */
  async access(): Promise<string> {
    const r = this.row(); if (!r) throw new HiggsfieldError('Higgsfield is not connected. Press Connect Higgsfield.', false, true);
    const s = this.secrets(r); if (!s) { this.drop('unreadable'); throw new HiggsfieldError('The saved Higgsfield sign-in could not be read. Connect Higgsfield again.', false, true); }
    if (Date.parse(r.expires_at) - this.now() > 60_000) return s.access;
    return this.refresh();
  }

  refresh(): Promise<string> { return (this.inflight ??= this.doRefresh().finally(() => { this.inflight = null; })); }

  private async doRefresh(): Promise<string> {
    const r = this.row(); const s = r ? this.secrets(r) : null;
    if (!r || !s) throw new HiggsfieldError('Higgsfield is not connected. Press Connect Higgsfield.', false, true);
    if (!s.refresh) { this.drop('no refresh token'); throw new HiggsfieldError('Higgsfield sign-in expired. Connect Higgsfield again.', false, true); }
    let res: Response;
    try {
      res = await this.fetchImpl(checkEndpoint(r.token_endpoint, 'The token address'), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: r.client_id, resource: 'https://mcp.higgsfield.ai/mcp' }).toString() });
    } catch { throw new HiggsfieldError('Could not reach Higgsfield to renew the sign-in', true); }
    const j: any = await res.json().catch(() => ({}));
    if (!res.ok || !j.access_token) {
      if (res.status === 400 || res.status === 401) { this.drop('refresh refused'); throw new HiggsfieldError('Higgsfield sign-in expired. Connect Higgsfield again.', false, true); }
      throw new HiggsfieldError(`Higgsfield could not renew the sign-in (${res.status})`, true);
    }
    // Refresh tokens may rotate: keep the new one when sent, the old one otherwise.
    const enc = this.box.encrypt(JSON.stringify({ access: String(j.access_token), refresh: typeof j.refresh_token === 'string' ? j.refresh_token : s.refresh }));
    const exp = new Date(this.now() + Math.max(60, Number(j.expires_in) || 3600) * 1000).toISOString();
    this.db.prepare('UPDATE higgsfield_account SET ciphertext=?,iv=?,tag=?,expires_at=?,updated_at=? WHERE id=1').run(enc.ciphertext, enc.iv, enc.tag, exp, nowIso());
    return String(j.access_token);
  }

  /** Forget the sign-in here, and ask Higgsfield to revoke it (best effort: it is deleted locally either way). */
  async disconnect(): Promise<{ revoked: boolean }> {
    const r = this.row(); if (!r) return { revoked: true };
    const s = this.secrets(r); let revoked = !r.revocation_endpoint;
    if (r.revocation_endpoint && s) {
      revoked = true;
      for (const [hint, tok] of [['refresh_token', s.refresh], ['access_token', s.access]] as const) {
        if (!tok) continue;
        try { const x = await this.fetchImpl(checkEndpoint(r.revocation_endpoint, 'The revocation address'), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: tok, token_type_hint: hint, client_id: r.client_id }).toString() }); if (!x.ok) revoked = false; } catch { revoked = false; }
      }
    }
    this.db.prepare('DELETE FROM higgsfield_account WHERE id=1').run();
    this.audit.log('user', 'higgsfield.disconnect', null, { revoked });
    return { revoked };
  }

  private drop(why: string) { this.db.prepare('DELETE FROM higgsfield_account WHERE id=1').run(); this.audit.log('system', 'higgsfield.signin_lost', null, { why }); }
}
