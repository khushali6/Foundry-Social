import { OvelleError } from '../errors.js';

/**
 * Hosted Higgsfield: a client for Higgsfield's MCP server, used only for the signed-in user's own Higgsfield account.
 *
 * Higgsfield issues one kind of token that can reach every one of its ~279 tools, including ones that publish websites,
 * run ads, rent GPUs or delete projects. The token cannot be narrowed, so the limit lives HERE: only the nine tools below
 * can be called, and each one's arguments are checked against a fixed shape before anything leaves this server. Nothing an
 * agent, a script or a Higgsfield reply says can add a tool or a field. The switches that change how Higgsfield charges
 * (free-trial, unlimited, use-credits and the like) are never sent.
 */
export const HIGGSFIELD_MCP_URL = 'https://mcp.higgsfield.ai/mcp';
export const ALLOWED_TOOLS = ['balance', 'list_workspaces', 'select_workspace', 'models_explore', 'estimate_video_cost', 'generate_video_batch', 'jobs_wait', 'job_status', 'media_import_url'] as const;
export type AllowedTool = (typeof ALLOWED_TOOLS)[number];
/** The only video models Ovelle runs. `auto` is Higgsfield's default (Seedance 2.6 at the time of writing). */
export const VIDEO_MODELS = ['auto', 'seedance_2_6'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUOTE = /^quote:[A-Za-z0-9_-]{6,80}$/;
const bad = (m: string): never => { throw new OvelleError('bad_request', `Higgsfield call refused: ${m}`); };
const obj = (v: unknown, what: string): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : bad(`${what} must be an object`));
const only = (o: Record<string, unknown>, keys: string[], what: string) => { for (const k of Object.keys(o)) if (!keys.includes(k)) bad(`${what} has a field that is not allowed: ${k.slice(0, 40)}`); };
const str = (v: unknown, what: string, max = 4000) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : bad(`${what} must be text up to ${max} characters`));
const int = (v: unknown, what: string, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : bad(`${what} must be a whole number from ${min} to ${max}`));
const uuid = (v: unknown, what: string) => (typeof v === 'string' && UUID.test(v) ? v : bad(`${what} must be an id`));
const oneOf = <T extends string>(v: unknown, list: readonly T[], what: string): T => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : bad(`${what} is not an allowed value`));

/** One video request. Plain fields only: no `ref` indirection, no billing switches, no folder or preset ids. Unknown fields are refused, not dropped. */
export function videoParams(raw: unknown): Record<string, unknown> {
  const p = obj(raw, 'params');
  // A quote from estimate_video_cost: "generate exactly what was priced". Nothing may ride along with it.
  if ('ref' in p) { only(p, ['ref'], 'a quote reference'); if (typeof p.ref !== 'string' || !QUOTE.test(p.ref)) bad('quote reference is not valid'); return { ref: p.ref }; }
  only(p, ['model', 'prompt', 'count', 'aspect_ratio', 'duration', 'mode', 'resolution', 'generate_audio', 'bitrate_mode', 'medias'], 'the video request');
  const out: Record<string, unknown> = {};
  out.model = p.model === undefined ? 'auto' : oneOf(p.model, VIDEO_MODELS, 'model');
  out.prompt = str(p.prompt, 'prompt', 6000); // text only — never { ref: 'sandbox:…' }
  out.count = 1; if (p.count !== undefined && p.count !== 1) bad('count must be 1; ask for another request instead');
  if (p.aspect_ratio !== undefined) out.aspect_ratio = oneOf(p.aspect_ratio, ['auto', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], 'aspect_ratio');
  if (p.duration !== undefined) out.duration = int(p.duration, 'duration', 4, 30);
  if (p.mode !== undefined) out.mode = oneOf(p.mode, ['t2v', 'omni_reference'], 'mode'); // editing and extending someone's video is not offered
  if (p.resolution !== undefined) out.resolution = oneOf(p.resolution, ['720p', '1080p'], 'resolution'); // 4k is not offered
  if (p.generate_audio !== undefined) { if (typeof p.generate_audio !== 'boolean') bad('generate_audio must be true or false'); out.generate_audio = p.generate_audio; }
  if (p.bitrate_mode !== undefined) out.bitrate_mode = oneOf(p.bitrate_mode, ['standard', 'high'], 'bitrate_mode');
  if (p.medias !== undefined) {
    if (!Array.isArray(p.medias) || p.medias.length > 10) bad('medias must be a list of up to 10');
    out.medias = (p.medias as unknown[]).map((m) => { const o = obj(m, 'a media item'); only(o, ['value', 'role'], 'a media item'); return { value: uuid(o.value, 'media id'), role: oneOf(o.role, ['image_references', 'start_image', 'end_image'], 'media role') }; });
  }
  return out;
}

/** The exact arguments each allowed tool may receive. Anything else throws before a request is made. */
export function checkArgs(tool: AllowedTool, raw: unknown): Record<string, unknown> {
  const a = obj(raw ?? {}, 'arguments');
  switch (tool) {
    case 'balance': case 'list_workspaces': only(a, [], tool); return {};
    case 'select_workspace': only(a, ['workspace_id'], tool); return { workspace_id: uuid(a.workspace_id, 'workspace id') };
    case 'models_explore': {
      only(a, ['action', 'type', 'model_id', 'limit', 'query'], tool);
      const out: Record<string, unknown> = { action: oneOf(a.action, ['list', 'search', 'get'], 'action'), type: 'video' }; // video models only
      if (a.model_id !== undefined) out.model_id = oneOf(a.model_id, VIDEO_MODELS, 'model');
      if (a.limit !== undefined) out.limit = int(a.limit, 'limit', 1, 50);
      if (a.query !== undefined) out.query = str(a.query, 'query', 200);
      return out;
    }
    case 'estimate_video_cost': only(a, ['params'], tool); return { params: videoParams(a.params) };
    case 'generate_video_batch': {
      only(a, ['requests'], tool);
      if (!Array.isArray(a.requests) || a.requests.length < 1 || a.requests.length > 12) bad('requests must be a list of 1 to 12');
      return { requests: (a.requests as unknown[]).map((r) => { const o = obj(r, 'a request'); only(o, ['index', 'params'], 'a request'); return { index: int(o.index, 'index', 0, 1000), params: videoParams(o.params) }; }) };
    }
    case 'jobs_wait': {
      only(a, ['jobs', 'timeout_seconds'], tool);
      if (!Array.isArray(a.jobs) || a.jobs.length < 1 || a.jobs.length > 12) bad('jobs must be a list of 1 to 12');
      const out: Record<string, unknown> = { jobs: (a.jobs as unknown[]).map((j) => { const o = obj(j, 'a job'); only(o, ['index', 'job_id'], 'a job'); return { index: int(o.index, 'index', 0, 1000), job_id: uuid(o.job_id, 'job id') }; }) };
      if (a.timeout_seconds !== undefined) out.timeout_seconds = int(a.timeout_seconds, 'timeout_seconds', 0, 15);
      return out;
    }
    case 'job_status': only(a, ['jobId'], tool); return { jobId: uuid(a.jobId, 'job id') };
    case 'media_import_url': {
      only(a, ['url', 'type'], tool);
      let u: URL; try { u = new URL(str(a.url, 'url', 2000)); } catch { return bad('url is not valid'); }
      if (u.protocol !== 'https:' || u.username || u.password) bad('only plain https links can be imported');
      return { url: u.toString(), type: a.type === undefined ? 'image' : oneOf(a.type, ['image'], 'type') };
    }
  }
}

export class HiggsfieldError extends OvelleError {
  /** `again` = worth trying again later (a network blip or a 5xx). `authExpired` = the user must press Connect Higgsfield again. */
  constructor(message: string, readonly again = false, readonly authExpired = false) { super(authExpired ? 'auth' : again ? 'network' : 'server', message); }
}

/** Where the client gets a token. `refresh` is asked at most once per call, after a 401. */
export interface TokenSource { access(): Promise<string>; refresh(): Promise<string> }
export interface McpResult { isError: boolean; data: any; text: string }

const MAX_BODY = 2_000_000; const TIMEOUT_MS = 40_000;

export class HiggsfieldMcp {
  private sid: string | null = null; private id = 0; private ready = false;
  constructor(private tokens: TokenSource, private fetchImpl: typeof fetch = fetch, private url = HIGGSFIELD_MCP_URL) {
    const u = new URL(url); if (u.protocol !== 'https:' || !(u.hostname === 'mcp.higgsfield.ai' || (u.hostname === '127.0.0.1' || u.hostname === 'localhost'))) throw new OvelleError('bad_request', 'The Higgsfield address is fixed');
  }

  /** The only way in. The tool must be on the allowlist and its arguments must match the fixed shape. */
  async call(tool: string, args: unknown): Promise<McpResult> {
    if (!(ALLOWED_TOOLS as readonly string[]).includes(tool)) throw new OvelleError('permission', 'That Higgsfield tool is not available to Ovelle');
    const clean = checkArgs(tool as AllowedTool, args);
    await this.init();
    const r = await this.rpc('tools/call', { name: tool, arguments: clean });
    const text = (r?.content ?? []).filter((c: any) => c?.type === 'text').map((c: any) => String(c.text)).join('\n').slice(0, 4000);
    if (r?.isError) throw new HiggsfieldError(text || 'Higgsfield refused the request');
    return { isError: false, data: r?.structuredContent ?? null, text };
  }

  private async init() {
    if (this.ready) return;
    await this.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ovelle', version: '1' } });
    await this.rpc('notifications/initialized', {}, true);
    this.ready = true;
  }

  private async rpc(method: string, params: unknown, notify = false, retried = false): Promise<any> {
    let token = await this.tokens.access();
    for (let attempt = 0; ; attempt++) {
      const headers: Record<string, string> = { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' };
      if (this.sid) headers['mcp-session-id'] = this.sid;
      const id = notify ? undefined : ++this.id;
      let res: Response;
      try {
        res = await this.fetchImpl(this.url, { method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), body: JSON.stringify(notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params }) });
      } catch (e) { throw new HiggsfieldError(`Could not reach Higgsfield (${(e as Error).name === 'TimeoutError' ? 'timed out' : 'network error'})`, true); }
      if (res.status === 401 && attempt === 0) { token = await this.tokens.refresh(); continue; }
      if (res.status === 401) throw new HiggsfieldError('Higgsfield sign-in expired. Connect Higgsfield again.', false, true);
      if (res.status === 404 && this.sid && !retried && method !== 'initialize') { this.sid = null; this.ready = false; await this.init(); return this.rpc(method, params, notify, true); } // session was dropped
      const sid = res.headers.get('mcp-session-id'); if (sid) this.sid = sid;
      const body = await res.text();
      if (body.length > MAX_BODY) throw new HiggsfieldError('Higgsfield sent a reply that is too large');
      if (notify) return null;
      if (!res.ok) throw new HiggsfieldError(`Higgsfield answered ${res.status}`, res.status >= 500 || res.status === 429);
      const msgs: any[] = (res.headers.get('content-type') ?? '').includes('event-stream')
        ? body.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
        : [safeJson(body)];
      const m = msgs.find((x) => x && x.id === id); if (!m) throw new HiggsfieldError('Higgsfield sent no answer', true);
      if (m.error) throw new HiggsfieldError(String(m.error.message ?? 'Higgsfield refused the request').slice(0, 300));
      return m.result;
    }
  }

  // The reads whose reply shape was observed on a real account.
  async balance(): Promise<{ credits: number; plan: string | null }> {
    const d = (await this.call('balance', {})).data; return { credits: Number(d?.credits), plan: typeof d?.subscription_plan_type === 'string' ? d.subscription_plan_type : null };
  }
  async workspaces(): Promise<{ id: string; type: string; role: string; selected: boolean; credits: number | null }[]> {
    const d = (await this.call('list_workspaces', {})).data; return (Array.isArray(d?.workspaces) ? d.workspaces : []).filter((w: any) => typeof w?.id === 'string' && UUID.test(w.id)).map((w: any) => ({ id: w.id, type: String(w.type ?? ''), role: String(w.user_role ?? ''), selected: !!w.is_selected, credits: typeof w.credits === 'number' ? w.credits : null }));
  }
  async selectWorkspace(id: string) { await this.call('select_workspace', { workspace_id: id }); }
  /** What a request would cost, in credits. Submits nothing. `quote` is the reference to send to generate exactly this request. */
  async estimate(params: unknown): Promise<{ credits: number; quote: string | null }> {
    const d = (await this.call('estimate_video_cost', { params })).data; const c = Number(d?.cost?.credits_exact ?? d?.cost?.credits);
    if (!Number.isFinite(c) || c < 0) throw new HiggsfieldError('Higgsfield gave no usable price');
    return { credits: c, quote: typeof d?.quote_ref === 'string' && QUOTE.test(d.quote_ref) ? d.quote_ref : null };
  }
}
function safeJson(s: string) { try { return JSON.parse(s); } catch { return null; } }
