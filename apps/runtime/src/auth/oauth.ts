import type { OAuthProvider } from './authStore.js';

export interface OAuthClient { id: string; secret: string }
export interface OAuthProfile { providerId: string; email: string; name: string; avatar: string | null }

/** Google and GitHub OAuth 2.0, called directly with fetch. Both are free. */
export function authorizeUrl(p: OAuthProvider, c: OAuthClient, redirectUri: string, state: string): string {
  if (p === 'google') {
    const q = new URLSearchParams({ client_id: c.id, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state, prompt: 'select_account' });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  }
  const q = new URLSearchParams({ client_id: c.id, redirect_uri: redirectUri, scope: 'read:user user:email', state, allow_signup: 'true' });
  return `https://github.com/login/oauth/authorize?${q}`;
}

async function json(r: Response, what: string) {
  if (!r.ok) throw new Error(`${what} failed (${r.status})`);
  return r.json() as Promise<Record<string, unknown>>;
}

export async function exchange(p: OAuthProvider, c: OAuthClient, redirectUri: string, code: string): Promise<OAuthProfile> {
  if (p === 'google') {
    const tok = await json(await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: redirectUri, grant_type: 'authorization_code' }) }), 'Google token exchange');
    const info = await json(await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { authorization: `Bearer ${tok.access_token}` } }), 'Google profile');
    if (!info.email || info.email_verified !== true) throw new Error('Your Google email is not verified.');
    return { providerId: String(info.sub), email: String(info.email), name: String(info.name ?? ''), avatar: typeof info.picture === 'string' ? info.picture : null };
  }
  const tok = await json(await fetch('https://github.com/login/oauth/access_token', { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify({ client_id: c.id, client_secret: c.secret, code, redirect_uri: redirectUri }) }), 'GitHub token exchange');
  if (!tok.access_token) throw new Error('GitHub did not return an access token.');
  const h = { authorization: `Bearer ${tok.access_token}`, accept: 'application/vnd.github+json', 'user-agent': 'foundry-login' };
  const user = await json(await fetch('https://api.github.com/user', { headers: h }), 'GitHub profile');
  const emails = (await (await fetch('https://api.github.com/user/emails', { headers: h })).json()) as { email: string; primary: boolean; verified: boolean }[];
  const primary = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) : undefined;
  if (!primary) throw new Error('Your GitHub account has no verified primary email.');
  return { providerId: String(user.id), email: primary.email, name: String(user.name ?? user.login ?? ''), avatar: typeof user.avatar_url === 'string' ? user.avatar_url : null };
}
