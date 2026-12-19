import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { OvelleError } from '../errors.js';
import { redact } from '../security/redact.js';

/**
 * Higgsfield through its official CLI (`npm install -g @higgsfield/cli`, then `higgsfield auth login`).
 *
 * Generations made this way use the owner's Higgsfield subscription credits instead of API billing. The CLI signs in with
 * OAuth in a browser on the same computer and keeps its own token; Ovelle never reads or stores it. Because one sign-in would
 * be shared by every account on a server, this provider is only offered in the local (single-user) app.
 *
 * Safety: the CLI is started directly (never through a shell), every value is passed as its own `--flag=value` argument, the
 * child gets only the environment it needs (no Ovelle keys or secrets), every call has a time limit, and output is redacted
 * before it reaches an error message. We call it `higgsfield` (or `higgs`), never `hf`: Hugging Face ships a CLI named `hf` too.
 */
export type HfState = 'ready' | 'not_installed' | 'signed_out' | 'no_workspace' | 'error' | 'hosted' | 'unchecked';
export interface HfStatus { state: HfState; detail: string; plan: string | null; credits: number | null; checkedAt: string | null; installed: boolean }
export interface HfRun { stdout: string; stderr: string; code: number }
export type HfRunner = (bin: string, args: string[], o: { signal?: AbortSignal; timeoutMs: number; env: NodeJS.ProcessEnv }) => Promise<HfRun>;

export const HF_INSTALL = 'npm install -g @higgsfield/cli';
export const HF_LOGIN = 'higgsfield auth login';
export const HF_VIDEO_MODEL = () => process.env.OVELLE_HIGGSFIELD_VIDEO_MODEL?.trim() || 'seedance_2_0';

/** Environment passed to the CLI: what it needs to find its config, reach the network and write temp files — nothing else. */
const ENV_KEEP = /^(PATH|PATHEXT|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|XDG_[A-Z_]+|TMPDIR|TEMP|TMP|LANG|LC_[A-Z_]+|TZ|SystemRoot|SYSTEMROOT|ComSpec|HTTPS?_PROXY|https?_proxy|NO_PROXY|no_proxy|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|HIGGSFIELD_(CONFIG_PATH|CREDENTIALS_PATH|WORKSPACE_ID|DISABLE_TELEMETRY|TELEMETRY))$/;
export function cliEnv(src: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(src)) if (v !== undefined && ENV_KEEP.test(k)) out[k] = v;
  out.HIGGSFIELD_NO_UPDATE_CHECK = '1'; out.NO_COLOR = '1';
  return out;
}

const defaultRunner: HfRunner = (bin, args, o) => new Promise((resolve) => {
  execFile(bin, args, { env: o.env, signal: o.signal, timeout: o.timeoutMs, maxBuffer: 8 * 1024 * 1024, windowsHide: true, shell: false }, (e, stdout, stderr) => {
    const err = e as (NodeJS.ErrnoException & { killed?: boolean }) | null;
    if (err && (err.name === 'AbortError' || o.signal?.aborted)) return resolve({ stdout: String(stdout ?? ''), stderr: 'aborted', code: -2 });
    if (err?.killed) return resolve({ stdout: String(stdout ?? ''), stderr: 'timed out', code: -3 });
    if (err?.code === 'ENOENT') return resolve({ stdout: '', stderr: 'not installed', code: -4 });
    resolve({ stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code: err ? (typeof err.code === 'number' ? err.code : 1) : 0 });
  });
});

/** Find the CLI: OVELLE_HIGGSFIELD_CLI (an absolute path) first, then `higgsfield` / `higgs` on PATH. On Windows the npm shim is a .cmd, which would need a shell, so the bundled hf.exe next to it is used instead. */
export function findCli(env: NodeJS.ProcessEnv = process.env): string | null {
  const explicit = env.OVELLE_HIGGSFIELD_CLI?.trim();
  if (explicit) return path.isAbsolute(explicit) && fs.existsSync(explicit) ? explicit : null;
  const dirs = (env.PATH ?? env.Path ?? '').split(path.delimiter).filter(Boolean);
  for (const name of ['higgsfield', 'higgs']) for (const d of dirs) {
    if (process.platform === 'win32') {
      if (fs.existsSync(path.join(d, `${name}.cmd`)) || fs.existsSync(path.join(d, `${name}.ps1`))) { const exe = path.join(d, 'node_modules', '@higgsfield', 'cli', 'vendor', 'hf.exe'); if (fs.existsSync(exe)) return exe; }
      if (fs.existsSync(path.join(d, `${name}.exe`))) return path.join(d, `${name}.exe`);
    } else {
      const p = path.join(d, name);
      try { fs.accessSync(p, fs.constants.X_OK); if (fs.statSync(p).isFile()) return p; } catch { /* next */ }
    }
  }
  return null;
}

/* ───────── reading the CLI's JSON (field names are read defensively; the CLI's output format is not a published contract) ───────── */
export function parseJson(text: string): unknown {
  const t = text.trim(); if (!t) return null;
  try { return JSON.parse(t); } catch { /* fall through */ }
  const lines = t.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('{') || l.startsWith('['));
  for (let i = lines.length - 1; i >= 0; i--) { try { return JSON.parse(lines[i]); } catch { /* next */ } }
  const s = t.indexOf('{'); const e = t.lastIndexOf('}');
  if (s >= 0 && e > s) { try { return JSON.parse(t.slice(s, e + 1)); } catch { /* none */ } }
  return null;
}
function walk(j: unknown, visit: (key: string, v: unknown, depth: number) => void, depth = 0, key = '') {
  if (depth > 6 || j == null) return;
  visit(key, j, depth);
  if (Array.isArray(j)) j.forEach((x) => walk(x, visit, depth + 1, key));
  else if (typeof j === 'object') for (const [k, v] of Object.entries(j as Record<string, unknown>)) walk(v, visit, depth + 1, k);
}
/** The first number under a key matching `re` (breadth by depth: a top-level `credits` wins over a nested one). */
export function findNumber(j: unknown, re: RegExp, not?: RegExp): number | null {
  let best: { v: number; d: number } | null = null;
  walk(j, (k, v, d) => { const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN; if (Number.isFinite(n) && re.test(k) && !(not && not.test(k)) && (!best || d < best.d)) best = { v: n, d }; });
  return best ? (best as { v: number }).v : null;
}
export function findString(j: unknown, re: RegExp): string | null {
  let best: { v: string; d: number } | null = null;
  walk(j, (k, v, d) => { if (typeof v === 'string' && v.trim() && re.test(k) && (!best || d < best.d)) best = { v: v.trim(), d }; });
  return best ? (best as { v: string }).v : null;
}
export function findJobId(j: unknown): string | null {
  const id = findString(j, /^(job_?id|jobId|request_?id|requestId|generation_?id|id|uuid)$/i);
  return id && /^[A-Za-z0-9_-]{3,128}$/.test(id) ? id : null;
}
/** The result URL of a finished video job: a public https link, preferring video files and video/result fields. */
export function findVideoUrl(j: unknown): string | null {
  const urls: { u: string; score: number }[] = [];
  walk(j, (k, v) => { if (typeof v === 'string' && /^https:\/\/\S+$/.test(v)) urls.push({ u: v, score: (/\.(mp4|mov|webm)(\?|$)/i.test(v) ? 2 : 0) + (/video|result|output|url/i.test(k) ? 1 : 0) - (/thumb|poster|preview|image|avatar/i.test(k + v) ? 3 : 0) }); });
  urls.sort((a, b) => b.score - a.score);
  return urls[0] && urls[0].score > 0 ? urls[0].u : null;
}
export function jobStatus(j: unknown): string | null { return findString(j, /^(status|state)$/i)?.toLowerCase() ?? null; }
/** Names of the parameters a model accepts, from `model get <job_type> --json` (array of {name}, or the keys of a params object). */
export function paramNames(j: unknown): Set<string> {
  const out = new Set<string>();
  walk(j, (k, v) => {
    if (/^(params|parameters|properties|inputs|args|arguments)$/i.test(k)) {
      if (Array.isArray(v)) for (const x of v) { const n = (x as { name?: unknown; key?: unknown })?.name ?? (x as { key?: unknown })?.key; if (typeof n === 'string') out.add(n); }
      else if (v && typeof v === 'object') for (const n of Object.keys(v)) out.add(n);
    }
  });
  return out;
}

/** Plain-language error from a failed CLI call; the kind decides whether the attempt may have been charged. */
export function cliError(r: HfRun, what: string, o: { submitted?: boolean } = {}): OvelleError {
  const msg = redact(`${r.stderr || r.stdout}`.replace(/\s+/g, ' ').trim().slice(0, 300));
  if (r.code === -4) return new OvelleError('auth', `The Higgsfield CLI is not installed on this computer. Install it with “${HF_INSTALL}”, then run “${HF_LOGIN}”.`);
  if (r.code === -3) return new OvelleError('timeout', `Higgsfield ${what} did not finish in time${o.submitted ? '; the job may still finish on Higgsfield' : ''}`);
  if (/not authenticated|session expired|login|unauthori[sz]ed|401/i.test(msg)) return new OvelleError('auth', `Higgsfield sign-in expired. Run “${HF_LOGIN}” on this computer, then retry. (${msg})`);
  if (/workspace/i.test(msg)) return new OvelleError('auth', `Higgsfield has no workspace selected. Run “higgsfield workspace list”, then “higgsfield workspace set <id>”. (${msg})`);
  if (/insufficient|not enough credits|out of credits|no credits|balance|top up|402/i.test(msg)) return new OvelleError('quota', `Not enough Higgsfield credits for ${what}. Top up or wait for your plan to renew, then retry. Nothing was charged. (${msg})`);
  if (/nsfw|moderat|safety|filtered/i.test(msg)) return new OvelleError('refusal', `Higgsfield filtered the ${what} (not charged). Try a different visual. (${msg})`, { detail: 'not_charged' });
  if (!o.submitted && /unknown (flag|param)|invalid (param|value|argument)|required|usage:/i.test(msg)) return new OvelleError('bad_request', `Higgsfield refused the ${what} request: ${msg}`);
  return new OvelleError('server', `Higgsfield ${what} failed: ${msg || `exit code ${r.code}`}`);
}

export class HiggsfieldCli {
  runner: HfRunner = defaultRunner;
  /** An explicit binary (tests); otherwise OVELLE_HIGGSFIELD_CLI or `higgsfield` / `higgs` found on PATH. */
  bin: string | null = null;
  private found: string | null | undefined = undefined;
  hosted = () => process.env.OVELLE_MULTI_USER === '1';
  status: HfStatus = { state: 'unchecked', detail: 'Not checked yet', plan: null, credits: null, checkedAt: null, installed: false };
  private costs = new Map<string, { at: number; credits: number }>();
  private params: { at: number; names: Set<string> } | null = null;
  private refreshing: Promise<HfStatus> | null = null;
  private warming: Promise<void> | null = null;

  /** Back to a fresh, unchecked state (tests, and after the owner signs out). */
  forget() { this.status = { state: 'unchecked', detail: 'Not checked yet', plan: null, credits: null, checkedAt: null, installed: false }; this.costs.clear(); this.params = null; this.found = undefined; }
  path(): string | null { if (this.bin) return this.bin; if (this.found === undefined) this.found = findCli(); return this.found; }
  /** The "key" the media generator asks for: a marker when the CLI is installed and signed in (Ovelle never holds the real token). */
  readyToken(): string | null { return !this.hosted() && this.status.state === 'ready' && this.path() ? 'higgsfield-cli' : null; }

  async run(args: string[], o: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<HfRun> {
    const bin = this.path(); if (!bin) return { stdout: '', stderr: 'not installed', code: -4 };
    return this.runner(bin, args, { signal: o.signal, timeoutMs: o.timeoutMs ?? 60_000, env: cliEnv() });
  }

  /** Signed in? Which plan, how many credits? Cached for `maxAgeMs`; concurrent callers share one check. */
  async refresh(maxAgeMs = 0): Promise<HfStatus> {
    if (this.hosted()) return (this.status = { state: 'hosted', detail: 'Higgsfield through your subscription works in the Ovelle app on your own computer. It is not available on the shared hosted server yet.', plan: null, credits: null, checkedAt: new Date().toISOString(), installed: false });
    if (this.refreshing) return this.refreshing; // a check already running (e.g. right after a clip) is newer than the cache
    if (maxAgeMs && this.status.checkedAt && Date.now() - Date.parse(this.status.checkedAt) < maxAgeMs && this.status.state !== 'unchecked') return this.status;
    this.refreshing = (async () => {
      this.found = undefined; // look again: the owner may have just installed it
      const installed = !!this.path(); const at = new Date().toISOString();
      if (!installed) return (this.status = { state: 'not_installed', detail: `The Higgsfield CLI is not installed. Run “${HF_INSTALL}”, then “${HF_LOGIN}”.`, plan: null, credits: null, checkedAt: at, installed });
      const r = await this.run(['account', 'status', '--json'], { timeoutMs: 30_000 });
      if (r.code !== 0) {
        const e = cliError(r, 'account check'); const msg = e.message;
        const state: HfState = /workspace/i.test(msg) ? 'no_workspace' : e.kind === 'auth' ? 'signed_out' : 'error';
        return (this.status = { state, detail: state === 'signed_out' ? `Not signed in to Higgsfield. Run “${HF_LOGIN}” on this computer, then press Check again.` : msg, plan: null, credits: null, checkedAt: at, installed });
      }
      const j = parseJson(r.stdout);
      const credits = findNumber(j, /credit|balance/i, /used|spent|limit_used/i);
      const plan = findString(j, /^(plan|plan_name|subscription|subscription_plan|tier)$/i);
      this.status = { state: 'ready', detail: `Signed in${plan ? `, ${plan} plan` : ''}${credits != null ? `, ${Math.floor(credits)} credits left` : ''}.`, plan, credits, checkedAt: at, installed };
      void this.warmCosts(); // estimates for the usual clip lengths, so plans and approvals can show credits without waiting
      return this.status;
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  /** Parameters the video model accepts (learned once from `model get`), so only supported flags are sent. */
  async modelParams(signal?: AbortSignal): Promise<Set<string>> {
    if (this.params && Date.now() - this.params.at < 6 * 3600_000) return this.params.names;
    const r = await this.run(['model', 'get', HF_VIDEO_MODEL(), '--json'], { signal, timeoutMs: 30_000 });
    const names = r.code === 0 ? paramNames(parseJson(r.stdout)) : new Set<string>();
    this.params = { at: Date.now(), names }; return names;
  }
  /** `--name=value` flags for a clip, using the model's own parameter names when known (falls back to Seedance's documented names). */
  async videoFlags(req: { prompt: string; durationSec: number; aspectRatio: string }, signal?: AbortSignal): Promise<string[]> {
    const names = await this.modelParams(signal);
    const pick = (...c: string[]) => (names.size ? c.find((x) => names.has(x)) : c[0]) ?? null;
    const out = [`--prompt=${req.prompt}`];
    const d = pick('duration', 'duration_sec', 'seconds', 'length'); if (d) out.push(`--${d}=${req.durationSec}`);
    const a = pick('aspect_ratio', 'aspectRatio', 'ratio'); if (a) out.push(`--${a}=${req.aspectRatio}`);
    const res = names.size ? pick('resolution', 'quality') : null; if (res) out.push(`--${res}=1080p`);
    const audio = names.size ? pick('generate_audio', 'audio', 'with_audio', 'sound') : null; if (audio) out.push(`--${audio}=false`); // voice and music are added during assembly
    return out;
  }

  /** Credits one clip of this length would cost (`generate cost`, free). Cached for an hour. */
  async cost(durationSec: number, aspectRatio = '9:16', signal?: AbortSignal): Promise<number | null> {
    const k = `${HF_VIDEO_MODEL()}:${durationSec}:${aspectRatio}`; const hit = this.costs.get(k);
    if (hit && Date.now() - hit.at < 3600_000) return hit.credits;
    const r = await this.run(['generate', 'cost', HF_VIDEO_MODEL(), ...(await this.videoFlags({ prompt: 'A calm product shot', durationSec, aspectRatio }, signal)), '--json'], { signal, timeoutMs: 30_000 });
    if (r.code !== 0) return null;
    const credits = findNumber(parseJson(r.stdout), /credit|cost|price|amount|total/i);
    if (credits == null || credits < 0) return null;
    this.costs.set(k, { at: Date.now(), credits }); return credits;
  }
  /** Cached estimate only (no CLI call): used by synchronous plan building. */
  cachedCost(durationSec: number, aspectRatio = '9:16'): number | null { return this.costs.get(`${HF_VIDEO_MODEL()}:${durationSec}:${aspectRatio}`)?.credits ?? null; }
  async warmCosts(durations: number[] = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) {
    if (this.warming) return this.warming;
    this.warming = (async () => { for (const d of durations) { if (this.status.state !== 'ready') break; try { await this.cost(d); } catch { /* estimates are best effort */ } } })().finally(() => { this.warming = null; });
    return this.warming;
  }

  /**
   * Make one clip: create the job (its id is handed to `onSubmitted` at once, so a crash resumes this job instead of paying again),
   * wait for it, and return the result URL. A resumed job skips the create step.
   */
  async video(req: { prompt: string; durationSec: number; aspectRatio: string; references: string[] }, signal: AbortSignal | undefined, opts: { resumeId?: string | null; onSubmitted?: (id: string) => void } = {}): Promise<{ url: string; jobId: string }> {
    let id = opts.resumeId ?? null;
    if (!id) {
      const flags = await this.videoFlags(req, signal);
      const refs = req.references.slice(0, 9).flatMap((p) => [`--image-references=${p}`]);
      const r = await this.run(['generate', 'create', HF_VIDEO_MODEL(), ...flags, ...refs, '--json'], { signal, timeoutMs: 5 * 60_000 });
      if (r.code === -2) throw new OvelleError('cancelled', 'Cancelled');
      if (r.code !== 0) throw cliError(r, 'video');
      id = findJobId(parseJson(r.stdout));
      if (!id) throw new OvelleError('invalid_response', 'Higgsfield accepted the video request but did not say which job it started (it may have been charged)');
      opts.onSubmitted?.(id);
    }
    const w = await this.run(['generate', 'wait', id, '--timeout=20m', '--interval=5s', '--quiet', '--json'], { signal, timeoutMs: 21 * 60_000 });
    if (w.code === -2) throw new OvelleError('cancelled', 'Cancelled');
    let j = parseJson(w.stdout);
    const st = jobStatus(j);
    if (w.code !== 0 || (st && /fail|error|cancel|nsfw|reject/.test(st))) {
      if (st && /nsfw|reject/.test(st)) throw new OvelleError('refusal', 'Higgsfield filtered the video as unsafe (not charged). Try a different visual.', { detail: 'not_charged' });
      if (st && /cancel/.test(st)) throw new OvelleError('server', 'The Higgsfield job was cancelled (not charged)', { detail: 'not_charged' });
      if (st && /fail|error/.test(st)) throw new OvelleError('server', `The Higgsfield job failed${findString(j, /^(error|message|reason)$/i) ? `: ${redact(findString(j, /^(error|message|reason)$/i)!.slice(0, 200))}` : ''} (not charged)`, { detail: 'not_charged' });
      throw cliError(w, 'video', { submitted: true });
    }
    let url = findVideoUrl(j);
    if (!url) { const g = await this.run(['generate', 'get', id, '--json'], { signal, timeoutMs: 60_000 }); if (g.code === 0) { j = parseJson(g.stdout); url = findVideoUrl(j); } }
    if (!url) throw new OvelleError('invalid_response', `Higgsfield job ${id} finished without a video link`);
    void this.refresh(); // balance changed
    return { url, jobId: id };
  }
}

/** One per process (the CLI's sign-in belongs to the computer, not to an Ovelle account). */
export const higgsfieldCli = new HiggsfieldCli();
