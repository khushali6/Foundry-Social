import crypto from 'node:crypto';
import type { HiggsfieldStatusDto } from '@ovelle/shared';
import { OvelleError } from '../errors.js';
import { HIGGSFIELD_MCP_URL, HiggsfieldMcp, HiggsfieldError } from '../media/higgsfieldMcp.js';
import { checkEndpoint, type HiggsfieldAccount } from './higgsfieldAccount.js';
import type { AuditLog } from './audit.js';

/**
 * "Connect Higgsfield" on the hosted app. The user presses the button, their browser goes to Higgsfield, they approve once, and
 * Higgsfield sends them back here with a one-time code. Ovelle swaps the code (plus the PKCE secret it kept) for a sign-in that
 * can be renewed, stores it encrypted, and from then on renews it by itself: the user is not asked again unless they disconnect
 * or Higgsfield revokes it. (Standard OAuth 2.1 with PKCE and dynamic client registration, as Higgsfield's MCP server advertises.)
 *
 * Security: the `state` value is random, single use, expires in 10 minutes, and lives only in this user's own workspace process,
 * so a callback can only finish a sign-in that the same signed-in user started. Higgsfield addresses must be https on higgsfield.ai.
 */
const TTL_MS = 10 * 60_000; const META_TTL_MS = 60 * 60_000;
const b64u = (b: Buffer) => b.toString('base64url');
export const CALLBACK_PATH = '/api/studio/higgsfield/callback';

interface Meta { authorize: string; token: string; register: string; revoke: string | null; scope: string }
// Shared by every user of this server: the public sign-in metadata and the one client registered per callback address.
let metaCache: { at: number; m: Meta } | null = null; const clients = new Map<string, string>();
export const resetHostedCaches = () => { metaCache = null; clients.clear(); };

export class HiggsfieldHosted {
  private pending = new Map<string, { verifier: string; redirect: string; clientId: string; meta: Meta; expires: number }>();
  readonly mcp: HiggsfieldMcp;
  private cache: { at: number; dto: HiggsfieldStatusDto } | null = null;
  constructor(readonly account: HiggsfieldAccount, private audit: AuditLog, private publicUrl: () => string | null, private fetchImpl: typeof fetch = fetch, private now: () => number = Date.now) {
    this.mcp = new HiggsfieldMcp(account, fetchImpl);
  }

  /** The hosted connect needs the server's public address (for the return trip). */
  available() { return !!this.publicUrl(); }
  private redirectUri() { const u = this.publicUrl(); if (!u) throw new OvelleError('bad_request', 'This server has no public address set (OVELLE_PUBLIC_URL), so Higgsfield cannot send people back to it.'); return `${u.replace(/\/+$/, '')}${CALLBACK_PATH}`; }

  private async getJson(url: string): Promise<any> {
    const r = await this.fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { accept: 'application/json' } });
    if (!r.ok) throw new Error(`${r.status}`); return r.json();
  }
  private async discover(): Promise<Meta> {
    if (metaCache && this.now() - metaCache.at < META_TTL_MS) return metaCache.m;
    try {
      const prm = await this.getJson('https://mcp.higgsfield.ai/.well-known/oauth-protected-resource/mcp');
      const issuer: string | undefined = prm.authorization_servers?.[0];
      const cands: string[] = [];
      if (issuer) { const u = new URL(checkEndpoint(issuer, 'The sign-in server')); const p = u.pathname.replace(/\/$/, ''); cands.push(`${u.origin}/.well-known/oauth-authorization-server${p}`, `${u.origin}/.well-known/openid-configuration${p}`); }
      cands.push('https://mcp.higgsfield.ai/.well-known/oauth-authorization-server'); // Higgsfield publishes the same document on its own address
      for (const c of cands) {
        try {
          const m = await this.getJson(c);
          if (!m.authorization_endpoint || !m.token_endpoint || !m.registration_endpoint) continue;
          if (Array.isArray(m.code_challenge_methods_supported) && !m.code_challenge_methods_supported.includes('S256')) continue;
          const meta: Meta = { authorize: checkEndpoint(m.authorization_endpoint, 'The sign-in address'), token: checkEndpoint(m.token_endpoint, 'The token address'), register: checkEndpoint(m.registration_endpoint, 'The registration address'), revoke: m.revocation_endpoint ? checkEndpoint(m.revocation_endpoint, 'The revocation address') : null, scope: 'openid email offline_access' };
          metaCache = { at: this.now(), m: meta }; return meta;
        } catch (e) { if (e instanceof OvelleError) throw e; }
      }
    } catch (e) { if (e instanceof OvelleError) throw e; }
    throw new OvelleError('network', 'Could not reach Higgsfield’s sign-in. Try again in a minute.');
  }
  private async clientFor(meta: Meta, redirect: string): Promise<string> {
    const known = clients.get(redirect); if (known) return known;
    const r = await this.fetchImpl(meta.register, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Ovelle', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: meta.scope }) });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.client_id !== 'string') throw new OvelleError('network', 'Higgsfield did not accept the connection request. Try again later.');
    clients.set(redirect, j.client_id); return j.client_id;
  }

  /** Step 1: the address to send the user's browser to. */
  async begin(): Promise<string> {
    const redirect = this.redirectUri(); const meta = await this.discover(); const clientId = await this.clientFor(meta, redirect);
    for (const [k, v] of this.pending) if (v.expires < this.now()) this.pending.delete(k);
    if (this.pending.size >= 5) this.pending.delete(this.pending.keys().next().value as string); // a few tries at most, never a growing list
    const verifier = b64u(crypto.randomBytes(48)); const state = b64u(crypto.randomBytes(24));
    this.pending.set(state, { verifier, redirect, clientId, meta, expires: this.now() + TTL_MS });
    const u = new URL(meta.authorize);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: clientId, redirect_uri: redirect, scope: meta.scope, state, code_challenge: b64u(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', resource: HIGGSFIELD_MCP_URL })) u.searchParams.set(k, v);
    return u.toString();
  }

  /** The user said no at Higgsfield: forget that attempt. */
  abandon(state: string) { this.pending.delete(state); }

  /** Step 2: Higgsfield sent the browser back with a code. Single use; refuses an unknown, used or expired state. */
  async finish(state: string, code: string): Promise<void> {
    const p = this.pending.get(state); this.pending.delete(state);
    if (!p || p.expires < this.now()) throw new OvelleError('bad_request', 'This sign-in link expired or was already used. Press Connect Higgsfield again.');
    if (!code || code.length > 2000) throw new OvelleError('bad_request', 'Higgsfield did not send a sign-in code.');
    const r = await this.fetchImpl(p.meta.token, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: p.redirect, client_id: p.clientId, code_verifier: p.verifier, resource: HIGGSFIELD_MCP_URL }).toString() });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.access_token !== 'string') throw new OvelleError('auth', 'Higgsfield did not complete the sign-in. Press Connect Higgsfield and try again.');
    this.account.save({ accessToken: j.access_token, refreshToken: typeof j.refresh_token === 'string' ? j.refresh_token : null, expiresIn: Number(j.expires_in) || 3600, clientId: p.clientId, tokenEndpoint: p.meta.token, revocationEndpoint: p.meta.revoke });
    this.cache = null;
    try { const ws = await this.mcp.workspaces(); if (ws.length === 1) { await this.mcp.selectWorkspace(ws[0]!.id); this.account.setWorkspace(ws[0]!.id); } } // one workspace: nothing to ask
    catch { /* the status call below reports it; the sign-in itself is saved */ }
  }

  async chooseWorkspace(id: string) {
    const ws = await this.mcp.workspaces(); if (!ws.some((w) => w.id === id)) throw new OvelleError('bad_request', 'That workspace is not on your Higgsfield account.');
    await this.mcp.selectWorkspace(id); this.account.setWorkspace(id); this.cache = null; this.audit.log('user', 'higgsfield.workspace', null, {});
  }

  async disconnect() { this.cache = null; return this.account.disconnect(); }

  /** The same shape the local Connect card reads, so one card serves both. Read from Higgsfield, never invented. */
  async status(force = false): Promise<HiggsfieldStatusDto> {
    if (!force && this.cache && this.now() - this.cache.at < 30_000) return this.cache.dto;
    const base = { plan: null, credits: null, checkedAt: new Date(this.now()).toISOString(), installed: true, install: '', login: '' };
    const dto = (d: Partial<HiggsfieldStatusDto> & Pick<HiggsfieldStatusDto, 'state' | 'detail'>): HiggsfieldStatusDto => ({ ...base, ...d } as HiggsfieldStatusDto);
    let out: HiggsfieldStatusDto;
    const acc = this.account.status();
    if (!this.available()) out = dto({ state: 'hosted', detail: 'This server has no public address configured, so Higgsfield cannot be connected here yet.' });
    else if (!acc.connected) out = dto({ state: 'signed_out', detail: 'Not connected. Press Connect Higgsfield.', connect: { step: 'idle', signInUrl: null, workspaces: [], error: null, startedAt: null, redirect: true } });
    else {
      try {
        if (!acc.workspaceId) {
          const ws = await this.mcp.workspaces();
          out = dto({ state: 'no_workspace', detail: 'Choose which Higgsfield workspace Ovelle should use.', connect: { step: 'choose_workspace', signInUrl: null, workspaces: ws.map((w) => ({ id: w.id, name: w.type === 'private' ? 'Personal workspace' : `Team workspace (${w.role})` })), error: null, startedAt: null, redirect: true } });
        } else {
          const b = await this.mcp.balance();
          out = dto({ state: 'ready', detail: `Connected${b.plan ? ` · ${b.plan} plan` : ''} · ${Math.floor(b.credits)} credits`, plan: b.plan, credits: Number.isFinite(b.credits) ? b.credits : null, connect: { step: 'done', signInUrl: null, workspaces: [], error: null, startedAt: null, redirect: true } });
        }
      } catch (e) {
        const lost = e instanceof HiggsfieldError && e.authExpired;
        out = lost ? dto({ state: 'signed_out', detail: 'Your Higgsfield sign-in ended. Press Connect Higgsfield.', connect: { step: 'idle', signInUrl: null, workspaces: [], error: null, startedAt: null, redirect: true } })
          : dto({ state: 'error', detail: `Could not read your Higgsfield account just now (${(e as Error).message.slice(0, 120)}). Try again in a moment.` });
      }
    }
    this.cache = { at: this.now(), dto: out }; return out;
  }
}
