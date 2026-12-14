/**
 * Multi-user servers sign people in with Clerk. When the server reports a Clerk key, load Clerk's script before the
 * app starts: it keeps the short-lived `__session` cookie fresh, which the server checks on every request.
 * On a single-user install /auth/config does not exist and this does nothing.
 */
interface ClerkLike { load(): Promise<void>; user?: { primaryEmailAddress?: { emailAddress: string } | null; fullName?: string | null } | null; signOut(): Promise<void> }
declare global { interface Window { Clerk?: ClerkLike } }

export async function initAuth(): Promise<void> {
  let cfg: { clerk?: { publishableKey: string; scriptUrl: string } } | null = null;
  try { const r = await fetch('/auth/config'); if (r.ok && (r.headers.get('content-type') ?? '').includes('json')) cfg = await r.json(); } catch { /* single-user */ }
  if (!cfg?.clerk) return;
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = cfg!.clerk!.scriptUrl; s.async = true; s.crossOrigin = 'anonymous';
    s.setAttribute('data-clerk-publishable-key', cfg!.clerk!.publishableKey);
    s.onload = () => resolve(); s.onerror = () => reject(new Error('Could not load sign-in'));
    document.head.appendChild(s);
  });
  await window.Clerk!.load();
  if (!window.Clerk!.user) window.location.href = '/login';
}

export function currentAccount(): { email: string; name: string } | null {
  const u = window.Clerk?.user; if (!u) return null;
  return { email: u.primaryEmailAddress?.emailAddress ?? '', name: u.fullName ?? '' };
}
export async function signOut() { await window.Clerk?.signOut(); window.location.href = '/login'; }
