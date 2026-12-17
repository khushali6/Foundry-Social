import net from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import { FoundryError } from '../errors.js';
import { guardedLookup, isPrivateAddress } from '../tools/safeFetch.js';

/**
 * Outbound guard for calls whose address the user can influence: model providers (a custom base URL) and media
 * downloads. Off on a personal install, where a provider on localhost (Ollama) is normal. A shared server turns it on,
 * so no signed-in user can point the server at its own private network, by IP or by a public name that resolves inward.
 * The operator can still allow named host:port pairs (the server's own Ollama, when they opt in to sharing it).
 */
let on = false; let allowed = new Set<string>(); let agent: Agent | null = null;

export function guardOutbound(enable: boolean, allowHostPorts: string[] = []) {
  on = enable; allowed = new Set(allowHostPorts.map((h) => h.toLowerCase()));
  if (enable && !agent) agent = new Agent({ connect: { lookup: guardedLookup(false) as any } });
}
export const outboundGuarded = () => on;

const hostPort = (u: URL) => `${u.hostname.replace(/^\[|\]$/g, '').toLowerCase()}:${u.port || (u.protocol === 'https:' ? '443' : '80')}`;

/** fetch, through the guard when it is on. Same contract as the global fetch. */
export async function guardedFetch(url: string | URL, init: RequestInit = {}): Promise<Response> {
  if (!on) return fetch(url, init);
  const u = new URL(String(url));
  if (allowed.has(hostPort(u))) return fetch(url, init);
  const h = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(h) && isPrivateAddress(h)) throw new FoundryError('permission', `Blocked: ${h} is a private address`);
  try {
    return await undiciFetch(u, { ...(init as any), dispatcher: agent! }) as unknown as Response;
  } catch (e) {
    const cause = (e as { cause?: unknown }).cause;
    if (cause instanceof FoundryError) throw cause; // the lookup refused a private address: say so, don't call it a network blip
    throw e;
  }
}
