import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { OvelleError } from '../errors.js';
import { redact } from '../security/redact.js';

/**
 * Higgsfield through its official CLI. The CLI comes with Ovelle (optional dependency `@higgsfield/cli`, pinned; its installer
 * checks the release against the checksums it ships), and the owner connects with one button: Ovelle runs `auth login`, which
 * opens Higgsfield's sign-in page in the browser, then picks the workspace. No terminal is needed.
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
/** The Connect button's progress: browser sign-in, then (when the account has several) choosing a workspace. */
export type HfConnectStep = 'idle' | 'signing_in' | 'choose_workspace' | 'done' | 'failed' | 'cancelled';
export interface HfWorkspace { id: string; name: string }
export interface HfConnect { step: HfConnectStep; signInUrl: string | null; workspaces: HfWorkspace[]; error: string | null; startedAt: string | null }
/** A long-running CLI process (the browser sign-in), read line by line. */
export interface HfProc { onLine(cb: (line: string) => void): void; done: Promise<number>; kill(): void }
export type HfSpawner = (bin: string, args: string[], env: NodeJS.ProcessEnv) => HfProc;
export interface HfRun { stdout: string; stderr: string; code: number }
export type HfRunner = (bin: string, args: string[], o: { signal?: AbortSignal; timeoutMs: number; env: NodeJS.ProcessEnv }) => Promise<HfRun>;

export const HF_INSTALL = 'npm install -g @higgsfield/cli';
export const HF_LOGIN = 'higgsfield auth login';
/** The video model the owner pinned (OVELLE_HIGGSFIELD_VIDEO_MODEL), or null to let Ovelle choose one the plan allows. */
export const HF_PINNED_MODEL = () => process.env.OVELLE_HIGGSFIELD_VIDEO_MODEL?.trim() || null;
/**
 * Text/image-to-video models to try, best first. Higgsfield does not say which plan a model needs (`model list` has no plan field),
 * but it refuses a model the plan does not include at once and free of charge ("\"Pro\" or \"Ultimate\" plan required"), so the
 * next one is tried. Seedance 2.0 needed Pro for the owner's Basic account in the live test.
 */
export const HF_MODEL_CANDIDATES = ['seedance_2_0', 'seedance_2_0_mini', 'kling_4_0_flash', 'kling3_0_turbo', 'kling2_6', 'wan2_6', 'minimax_hailuo', 'veo3_1_lite', 'grok_video_v15_lite', 'muse_video_2_0'];
/**
 * Values a model rejected and what it allows, from a refusal such as
 * `Error: Invalid values: resolution=1080p (allowed: 480p,720p)` (Seedance 2.0 Mini, live test). Returns the value to use instead
 * for each parameter: for numbers and resolutions the largest allowed value not above the one asked (else the smallest), otherwise
 * the first allowed value.
 */
export function allowedFixes(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of text.matchAll(/([A-Za-z_][\w-]*)=([^\s(,]+)\s*\(allowed:\s*([^)]+)\)/g)) {
    const allowed = m[3].split(',').map((x) => x.trim()).filter(Boolean); if (!allowed.length || allowed.includes(m[2])) continue;
    const px = (v: string) => { const r = v.match(/^(\d+(?:\.\d+)?)(p|k|s)?$/i); return r ? Number(r[1]) * (/k/i.test(r[2] ?? '') ? 1000 : 1) : NaN; }; // 720p, 4k, 10, 10s
    const res = allowed.filter((v) => !Number.isNaN(px(v))).sort((a, b) => px(b) - px(a));
    out[m[1]] = res.length && !Number.isNaN(px(m[2])) ? (res.find((v) => px(v) <= px(m[2])) ?? res.at(-1)!) : allowed[0];
  }
  return out;
}
/** Plans known not to include a model, from Higgsfield's own refusal (live test, Basic plan: `"Pro" or "Ultimate" plan required` for Seedance 2.0). Other plans are tried. */
export const HF_PLAN_EXCLUDED: Record<string, string[]> = { seedance_2_0: ['basic', 'free'] };
/** A refusal because the account's plan does not include the model. */
export const PLAN_REFUSAL = /plan required|upgrade (?:your|to)|not available (?:on|for) your plan|requires? (?:a )?(?:pro|ultimate|higher) plan/i;
/** Kept for callers that only need a name; the live choice is HiggsfieldCli.model(). */
export const HF_VIDEO_MODEL = () => HF_PINNED_MODEL() ?? higgsfieldCli.model();
/** Clip resolution sent to Higgsfield (credits scale with it). OVELLE_HIGGSFIELD_RESOLUTION = 480p | 720p | 1080p; anything else means 1080p. */
export const HF_RESOLUTION = () => { const v = process.env.OVELLE_HIGGSFIELD_RESOLUTION?.trim().toLowerCase(); return v && /^(480p|720p|1080p)$/.test(v) ? v : '1080p'; };

/** Environment passed to the CLI: what it needs to find its config, reach the network and write temp files — nothing else. */
const ENV_KEEP = /^(PATH|PATHEXT|HOME|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|DBUS_SESSION_BUS_ADDRESS|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|XDG_[A-Z_]+|TMPDIR|TEMP|TMP|LANG|LC_[A-Z_]+|TZ|SystemRoot|SYSTEMROOT|ComSpec|HTTPS?_PROXY|https?_proxy|NO_PROXY|no_proxy|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|HIGGSFIELD_(CONFIG_PATH|CREDENTIALS_PATH|WORKSPACE_ID|DISABLE_TELEMETRY|TELEMETRY))$/;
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

const defaultSpawner: HfSpawner = (bin, args, env) => {
  const child = spawn(bin, args, { env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const subs: ((l: string) => void)[] = [];
  for (const st of [child.stdout, child.stderr]) readline.createInterface({ input: st }).on('line', (l) => subs.forEach((f) => f(l)));
  const done = new Promise<number>((resolve) => { child.on('error', () => resolve(-4)); child.on('close', (code) => resolve(code ?? -2)); });
  return { onLine: (cb) => { subs.push(cb); }, done, kill: () => { try { child.kill(); } catch { /* gone */ } } };
};

/** The CLI installed with Ovelle (node_modules/@higgsfield/cli/vendor/hf), run directly, not through its node wrapper. */
export function bundledCli(): string | null {
  try {
    const dir = path.dirname(createRequire(import.meta.url).resolve('@higgsfield/cli/package.json'));
    const p = path.join(dir, 'vendor', process.platform === 'win32' ? 'hf.exe' : 'hf');
    return fs.existsSync(p) ? p : null;
  } catch { return null; }
}

/** Find the CLI: OVELLE_HIGGSFIELD_CLI (an absolute path) first, then the copy installed with Ovelle, then `higgsfield` / `higgs` on PATH. On Windows the npm shim is a .cmd, which would need a shell, so the bundled hf.exe next to it is used instead. */
export function findCli(env: NodeJS.ProcessEnv = process.env, o: { bundled?: boolean } = {}): string | null {
  const explicit = env.OVELLE_HIGGSFIELD_CLI?.trim();
  if (explicit) return path.isAbsolute(explicit) && fs.existsSync(explicit) ? explicit : null;
  if (o.bundled !== false) { const b = bundledCli(); if (b) return b; }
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
/**
 * The job id in a `generate create` reply. The CLI can start several jobs per command, so the id may sit in a list (`job_ids`,
 * `jobs: [{ id }]`) or be a number; in the live test a plain reader found none although Higgsfield had started (and charged) both
 * jobs. Last resort: a UUID anywhere in the reply text.
 */
export function findJobId(j: unknown, raw = ''): string | null {
  const KEY = /^(job_?ids?|jobIds?|request_?ids?|requestIds?|generation_?ids?|generationIds?|ids?|uuid|job_set_id)$/i;
  let best: { v: string; d: number } | null = null;
  walk(j, (k, v, d) => { const s = typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.trim() : ''; if (s && KEY.test(k) && /^[A-Za-z0-9_-]{3,128}$/.test(s) && (!best || d < best.d)) best = { v: s, d }; });
  if (best) return (best as { v: string }).v;
  return raw.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i)?.[0] ?? null;
}
/** Jobs in a `generate list` reply that started within [from, to] (ms), oldest first: { id, at, text } where text is the job as JSON. */
export function jobsBetween(j: unknown, from: number, to: number): { id: string; at: number; text: string }[] {
  const out: { id: string; at: number; text: string }[] = []; const seen = new Set<string>();
  const time = (v: unknown) => typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : typeof v === 'string' ? Date.parse(v) : NaN;
  walk(j, (_k, v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return; const o = v as Record<string, unknown>;
    const idv = o.id ?? o.job_id ?? o.jobId ?? o.request_id ?? o.generation_id; const id = idv == null ? '' : String(idv);
    const at = time(o.created_at ?? o.createdAt ?? o.created ?? o.started_at ?? o.timestamp ?? o.submitted_at);
    if (!/^[A-Za-z0-9_-]{3,128}$/.test(id) || Number.isNaN(at) || seen.has(id)) return;
    if (at >= from && at <= to) { seen.add(id); out.push({ id, at, text: JSON.stringify(o).slice(0, 2000) }); }
  });
  return out.sort((a, b) => a.at - b.at);
}
/** The result URL of a finished video job: a public https link, preferring video files and video/result fields. */
export function findVideoUrl(j: unknown): string | null {
  const urls: { u: string; score: number }[] = [];
  walk(j, (k, v) => { if (typeof v === 'string' && /^https:\/\/\S+$/.test(v)) urls.push({ u: v, score: (/\.(mp4|mov|webm)(\?|$)/i.test(v) ? 2 : 0) + (/video|result|output|url/i.test(k) ? 1 : 0) - (/thumb|poster|preview|image|avatar/i.test(k + v) ? 3 : 0) }); });
  urls.sort((a, b) => b.score - a.score);
  return urls[0] && urls[0].score > 0 ? urls[0].u : null;
}
/**
 * Workspaces from `workspace list --json`, read defensively: every object with an id and a name. A personal workspace
 * comes back with `"name": null` (CLI 1.2.2: `[{ id, name: null, plan_type: "basic", credits, is_selected, user_role }]`),
 * so an unnamed object that carries workspace fields (a `name` key, `plan_type`, `is_selected` or `user_role`) is kept
 * with a generated label; an object with only an id is still ignored.
 */
export function parseWorkspaces(j: unknown): HfWorkspace[] {
  const out: HfWorkspace[] = [];
  walk(j, (_k, v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return;
    const o = v as Record<string, unknown>;
    const id = [o.id, o.workspace_id, o.workspaceId, o.uuid].find((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(x)) as string | undefined;
    if (!id || out.some((w) => w.id === id)) return;
    const name = [o.name, o.title, o.slug, o.workspace_name].find((x) => typeof x === 'string' && x.trim()) as string | undefined;
    if (name) { out.push({ id, name: name.trim().slice(0, 120) }); return; }
    if (!('name' in o || 'plan_type' in o || 'is_selected' in o || 'user_role' in o)) return;
    const plan = typeof o.plan_type === 'string' && /^[A-Za-z0-9 _-]{1,40}$/.test(o.plan_type) ? ` (${o.plan_type} plan)` : '';
    out.push({ id, name: `Personal workspace${plan}` });
  });
  return out;
}
/** The https sign-in address in the CLI's sign-in.html (Higgsfield's own OAuth page only), for an "Open sign-in page" link. */
export function signInUrlFrom(html: string): string | null {
  for (const m of html.matchAll(/https:\/\/[^"'<>\s]+/g)) {
    try { const u = new URL(m[0].replace(/&amp;/g, '&')); if (u.protocol === 'https:' && (u.hostname === 'higgsfield.ai' || u.hostname.endsWith('.higgsfield.ai'))) return u.toString(); } catch { /* next */ }
  }
  return null;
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
  if (r.code === -4) return new OvelleError('auth', `Higgsfield's connector is not installed. Reinstall Ovelle's packages (npm install), then press Connect Higgsfield.`);
  if (r.code === -3) return new OvelleError('timeout', `Higgsfield ${what} did not finish in time${o.submitted ? '; the job may still finish on Higgsfield' : ''}`);
  if (/not authenticated|session expired|login|unauthori[sz]ed|401/i.test(msg)) return new OvelleError('auth', `Higgsfield is not connected (or the sign-in expired). Press Connect Higgsfield under Providers → Media, then retry. (${msg})`);
  if (/workspace/i.test(msg)) return new OvelleError('auth', `Higgsfield has no workspace selected. Press Connect Higgsfield under Providers → Media to choose one. (${msg})`);
  if (/insufficient|not enough credits|out of credits|no credits|balance|top up|402/i.test(msg)) return new OvelleError('quota', `Not enough Higgsfield credits for ${what}. Top up or wait for your plan to renew, then retry. Nothing was charged. (${msg})`);
  if (/nsfw|moderat|safety|filtered/i.test(msg)) return new OvelleError('refusal', `Higgsfield filtered the ${what} (not charged). Try a different visual. (${msg})`, { detail: 'not_charged' });
  if (!o.submitted && /unknown (flag|param)|invalid (param|value|argument)|required|usage:/i.test(msg)) return new OvelleError('bad_request', `Higgsfield refused the ${what} request: ${msg}`);
  return new OvelleError('server', `Higgsfield ${what} failed: ${msg || `exit code ${r.code}`}`);
}

export class HiggsfieldCli implements HfVideoSource {
  runner: HfRunner = defaultRunner;
  spawner: HfSpawner = defaultSpawner;
  /** Where the CLI is looked for (tests replace it so they never touch a real install). */
  locate: () => string | null = () => findCli();
  connect: HfConnect = { step: 'idle', signInUrl: null, workspaces: [], error: null, startedAt: null };
  private login: HfProc | null = null;
  /** An explicit binary (tests); otherwise OVELLE_HIGGSFIELD_CLI or `higgsfield` / `higgs` found on PATH. */
  bin: string | null = null;
  private found: string | null | undefined = undefined;
  hosted = () => process.env.OVELLE_MULTI_USER === '1';
  status: HfStatus = { state: 'unchecked', detail: 'Not checked yet', plan: null, credits: null, checkedAt: null, installed: false };
  private costs = new Map<string, { at: number; credits: number }>();
  private params: { at: number; model: string; names: Set<string> } | null = null;
  /** Per model: parameter values it told us to use instead (learned from free refusals), e.g. resolution 720p for Seedance Mini. */
  private fixes = new Map<string, Record<string, string>>();
  /** Learn allowed values from a refusal; true when something changed, so the request is worth sending again. */
  private learnFixes(model: string, text: string): boolean {
    const f = allowedFixes(text); if (!Object.keys(f).length) return false;
    const cur = this.fixes.get(model) ?? {}; const next = { ...cur, ...f };
    if (JSON.stringify(next) === JSON.stringify(cur)) return false;
    this.fixes.set(model, next); this.saveState(); return true;
  }
  /** Where what was learned (models the plan refuses, allowed values) is kept, so a restart does not price a refused model again. */
  private stateFile: string | null = null;
  useStateFile(file: string | null) {
    this.stateFile = file; this.planBlocked.clear(); this.fixes.clear(); this.costs.clear();
    if (!file) return;
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8')) as { planBlocked?: unknown; fixes?: unknown };
      for (const m of Array.isArray(j.planBlocked) ? j.planBlocked : []) if (typeof m === 'string' && HF_MODEL_CANDIDATES.includes(m)) this.planBlocked.add(m);
      if (j.fixes && typeof j.fixes === 'object') for (const [m, v] of Object.entries(j.fixes as Record<string, unknown>)) if (v && typeof v === 'object') this.fixes.set(m, Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => typeof x === 'string')) as Record<string, string>);
    } catch { /* nothing learned yet */ }
  }
  private saveState() {
    if (!this.stateFile) return;
    try { fs.writeFileSync(this.stateFile, JSON.stringify({ planBlocked: [...this.planBlocked], fixes: Object.fromEntries(this.fixes) }, null, 2)); } catch { /* best effort: it is relearned for free */ }
  }
  /** Models this account's plan refused (learned, free of charge); skipped until sign-out. */
  private planBlocked = new Set<string>();
  /** The model in use: the pinned one, else the best candidate the plan has not refused. */
  /** Known before any refusal: Higgsfield has refused this model to this plan before. */
  private planExcludes(m: string): boolean { const plan = this.status.plan?.toLowerCase(); return !!plan && (HF_PLAN_EXCLUDED[m] ?? []).includes(plan); }
  model(): string { return HF_PINNED_MODEL() ?? HF_MODEL_CANDIDATES.find((m) => !this.planBlocked.has(m) && !this.planExcludes(m)) ?? HF_MODEL_CANDIDATES.at(-1)!; }
  /** Models the plan refused so far (for status and preflight). */
  refusedModels(): string[] { return [...this.planBlocked]; }
  /** Note a plan refusal and move on to the next model; false when the model is pinned or nothing is left to try. */
  private blockForPlan(model: string): boolean {
    if (HF_PINNED_MODEL()) return false;
    this.planBlocked.add(model); this.params = null; this.saveState();
    return HF_MODEL_CANDIDATES.some((m) => !this.planBlocked.has(m));
  }
  private refreshing: Promise<HfStatus> | null = null;
  private warming: Promise<void> | null = null;

  /** Back to a fresh, unchecked state (tests, and after the owner signs out). */
  forget() { this.status = { state: 'unchecked', detail: 'Not checked yet', plan: null, credits: null, checkedAt: null, installed: false }; this.costs.clear(); this.params = null; this.planBlocked.clear(); this.fixes.clear(); this.saveState(); this.found = undefined; this.login?.kill(); this.login = null; this.connect = { step: 'idle', signInUrl: null, workspaces: [], error: null, startedAt: null }; }
  path(): string | null { if (this.bin) return this.bin; if (this.found === undefined) this.found = this.locate(); return this.found; }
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
      if (!installed) return (this.status = { state: 'not_installed', detail: `Higgsfield's connector is not installed. It comes with Ovelle: reinstall Ovelle's packages (npm install) and restart. Or install it yourself: ${HF_INSTALL}.`, plan: null, credits: null, checkedAt: at, installed });
      const r = await this.run(['account', 'status', '--json'], { timeoutMs: 30_000 });
      if (r.code !== 0) {
        const e = cliError(r, 'account check'); const msg = e.message;
        const state: HfState = /workspace/i.test(msg) ? 'no_workspace' : e.kind === 'auth' ? 'signed_out' : 'error';
        const detail = state === 'signed_out' ? 'Not connected. Press Connect Higgsfield and approve Ovelle in the browser window that opens.' : state === 'no_workspace' ? 'Not connected yet, or no workspace chosen. Press Connect Higgsfield: it signs you in if needed, then asks which workspace to use.' : msg;
        return (this.status = { state, detail, plan: null, credits: null, checkedAt: at, installed });
      }
      const j = parseJson(r.stdout);
      const credits = findNumber(j, /credit|balance/i, /used|spent|limit_used/i);
      const plan = findString(j, /^(plan|plan_name|plan_type|planType|subscription|subscription_plan|subscription_plan_type|tier)$/i); // workspace list says plan_type, account status subscription_plan_type
      this.status = { state: 'ready', detail: `Signed in${plan ? `, ${plan} plan` : ''}${credits != null ? `, ${Math.floor(credits)} credits left` : ''}.`, plan, credits, checkedAt: at, installed };
      void this.warmCosts(); // estimates for the usual clip lengths, so plans and approvals can show credits without waiting
      return this.status;
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  /* ───────── Connect button: browser sign-in, then the workspace ───────── */
  private setConnect(p: Partial<HfConnect>) { this.connect = { ...this.connect, ...p }; }
  /**
   * Start connecting. Signed out: runs `auth login`, which opens Higgsfield's sign-in page in the browser on this computer
   * (the CLI receives the approval on a local loopback address and keeps its own token). Signed in without a workspace:
   * goes straight to choosing one. Returns at once; the UI follows `connect`.
   */
  async start(): Promise<HfConnect> {
    if (this.hosted()) throw new OvelleError('permission', 'Higgsfield through your subscription works in the Ovelle app on your own computer, not on the shared hosted server.');
    if (this.connect.step === 'signing_in') return this.connect;
    const bin = this.path(); if (!bin) { await this.refresh(); throw new OvelleError('missing_input', this.status.detail); }
    const st = await this.refresh();
    if (st.state === 'ready') { this.setConnect({ step: 'done', error: null, signInUrl: null, workspaces: [] }); return this.connect; }
    // The CLI reports "No workspace selected" before it checks the sign-in, so that alone does not mean signed in: if the
    // workspaces can be listed, go straight to choosing one; otherwise sign in first.
    if (st.state === 'no_workspace') {
      const r = await this.run(['workspace', 'list', '--json'], { timeoutMs: 30_000 });
      if (r.code === 0 && parseWorkspaces(parseJson(r.stdout)).length) { await this.listWorkspaces(r); return this.connect; }
    }
    const proc = this.spawner(bin, ['auth', 'login', '--no-color'], cliEnv()); this.login = proc;
    this.connect = { step: 'signing_in', signInUrl: null, workspaces: [], error: null, startedAt: new Date().toISOString() };
    const tail: string[] = [];
    proc.onLine((raw) => {
      const line = raw.trim(); if (!line) return; tail.push(line); if (tail.length > 6) tail.shift();
      const file = /file:\/\/\S+?sign-in\.html/.exec(line)?.[0];
      if (file) { try { const html = fs.readFileSync(fileURLToPath(file), 'utf8'); const u = signInUrlFrom(html); if (u) this.setConnect({ signInUrl: u }); } catch { /* the CLI opened the browser itself */ } }
      else if (!this.connect.signInUrl) { const u = signInUrlFrom(line); if (u) this.setConnect({ signInUrl: u }); }
    });
    const timer = setTimeout(() => { if (this.login === proc) { proc.kill(); this.setConnect({ step: 'failed', error: 'The sign-in was not approved within 5 minutes. Press Connect Higgsfield to try again.' }); } }, 5 * 60_000);
    timer.unref?.();
    void proc.done.then(async (code) => {
      clearTimeout(timer); if (this.login !== proc) return; this.login = null;
      if (this.connect.step !== 'signing_in') return; // cancelled or timed out
      if (code !== 0) { this.setConnect({ step: 'failed', error: `Higgsfield sign-in did not finish${code === -4 ? ': the connector could not start' : ''}. ${redact(tail.join(' ').slice(-240))}`.trim() }); return; }
      this.setConnect({ signInUrl: null });
      await this.listWorkspaces().catch((e) => this.setConnect({ step: 'failed', error: (e as Error).message }));
    });
    return this.connect;
  }
  /** After sign-in: one workspace is chosen for you; several are offered to choose from. */
  private async listWorkspaces(listed?: HfRun) {
    if (!listed) { const st = await this.refresh(); if (st.state === 'ready') { this.setConnect({ step: 'done', error: null, workspaces: [] }); return; } }
    const r = listed ?? await this.run(['workspace', 'list', '--json'], { timeoutMs: 30_000 });
    if (r.code !== 0) { this.setConnect({ step: 'failed', error: cliError(r, 'workspace list').message }); return; }
    const ws = parseWorkspaces(parseJson(r.stdout));
    if (!ws.length) { this.setConnect({ step: 'failed', error: 'Signed in, but Higgsfield listed no workspace for this account. Open higgsfield.ai to create one, then press Connect Higgsfield again.' }); return; }
    if (ws.length === 1) { await this.useWorkspace(ws[0].id, ws); return; }
    this.setConnect({ step: 'choose_workspace', workspaces: ws, error: null });
  }
  /** Use one of the workspaces Higgsfield listed (an id that was not listed is refused). */
  async useWorkspace(id: string, listed: HfWorkspace[] = this.connect.workspaces): Promise<HfConnect> {
    if (this.hosted()) throw new OvelleError('permission', 'Not available on the shared hosted server.');
    if (!listed.some((w) => w.id === id)) throw new OvelleError('bad_request', 'Choose one of the workspaces Higgsfield listed.');
    const r = await this.run(['workspace', 'set', id], { timeoutMs: 30_000 });
    if (r.code !== 0) { this.setConnect({ step: 'failed', error: cliError(r, 'workspace choice').message }); return this.connect; }
    const st = await this.refresh();
    this.setConnect(st.state === 'ready' ? { step: 'done', error: null, workspaces: [] } : { step: 'failed', error: st.detail });
    return this.connect;
  }
  cancel(): HfConnect {
    if (this.connect.step === 'signing_in') { const p = this.login; this.login = null; p?.kill(); this.setConnect({ step: 'cancelled', signInUrl: null }); }
    else if (this.connect.step === 'choose_workspace') this.setConnect({ step: 'cancelled', workspaces: [] });
    return this.connect;
  }
  /** Sign this computer out of Higgsfield (`auth logout`: the CLI deletes its own token). */
  async disconnect(): Promise<HfStatus> {
    if (this.hosted()) throw new OvelleError('permission', 'Not available on the shared hosted server.');
    this.cancel();
    const r = await this.run(['auth', 'logout'], { timeoutMs: 30_000 });
    if (r.code !== 0 && r.code !== -4) throw cliError(r, 'sign-out');
    this.costs.clear(); this.planBlocked.clear(); this.fixes.clear(); this.saveState(); this.connect = { step: 'idle', signInUrl: null, workspaces: [], error: null, startedAt: null };
    return this.refresh();
  }

  /** Parameters the video model accepts (learned once from `model get`), so only supported flags are sent. */
  async modelParams(signal?: AbortSignal): Promise<Set<string>> {
    const model = this.model();
    if (this.params && this.params.model === model && Date.now() - this.params.at < 6 * 3600_000) return this.params.names;
    const r = await this.run(['model', 'get', model, '--json'], { signal, timeoutMs: 30_000 });
    const names = r.code === 0 ? paramNames(parseJson(r.stdout)) : new Set<string>();
    this.params = { at: Date.now(), model, names }; return names;
  }
  /** `--name=value` flags for a clip, using the model's own parameter names when known (falls back to Seedance's documented names). */
  async videoFlags(req: { prompt: string; durationSec: number; aspectRatio: string }, signal?: AbortSignal): Promise<string[]> {
    const names = await this.modelParams(signal);
    const pick = (...c: string[]) => (names.size ? c.find((x) => names.has(x)) : c[0]) ?? null;
    const out = [`--prompt=${req.prompt}`];
    const d = pick('duration', 'duration_sec', 'seconds', 'length'); if (d) out.push(`--${d}=${req.durationSec}`);
    const a = pick('aspect_ratio', 'aspectRatio', 'ratio'); if (a) out.push(`--${a}=${req.aspectRatio}`);
    const res = names.size ? pick('resolution', 'quality') : null; if (res) out.push(`--${res}=${HF_RESOLUTION()}`);
    const audio = names.size ? pick('generate_audio', 'audio', 'with_audio', 'sound') : null; if (audio) out.push(`--${audio}=false`); // voice and music are added during assembly
    const fix = this.fixes.get(this.model()) ?? {};
    return out.map((x) => { const k = x.match(/^--([^=]+)=/)?.[1]; return k && k !== 'prompt' && fix[k] != null ? `--${k}=${fix[k]}` : x; });
  }

  /** Credits one clip of this length would cost (`generate cost`, free). Cached for an hour. */
  async cost(durationSec: number, aspectRatio = '9:16', signal?: AbortSignal): Promise<number | null> {
    for (let i = 0; i <= HF_MODEL_CANDIDATES.length * 2; i++) {
      const model = this.model(); const k = `${model}:${HF_RESOLUTION()}:${JSON.stringify(this.fixes.get(model) ?? {})}:${durationSec}:${aspectRatio}`; const hit = this.costs.get(k);
      if (hit && Date.now() - hit.at < 3600_000) return hit.credits;
      const r = await this.run(['generate', 'cost', model, ...(await this.videoFlags({ prompt: 'A calm product shot', durationSec, aspectRatio }, signal)), '--json'], { signal, timeoutMs: 30_000 });
      if (r.code !== 0) { const t = `${r.stderr}\n${r.stdout}`; if ((PLAN_REFUSAL.test(t) && this.blockForPlan(model)) || this.learnFixes(model, t)) continue; return null; }
      const credits = findNumber(parseJson(r.stdout), /credit|cost|price|amount|total/i);
      if (credits == null || credits < 0) return null;
      this.costs.set(k, { at: Date.now(), credits }); return credits;
    }
    return null;
  }
  /** Cached estimate only (no CLI call): used by synchronous plan building. */
  cachedCost(durationSec: number, aspectRatio = '9:16'): number | null { return this.costs.get(`${this.model()}:${HF_RESOLUTION()}:${JSON.stringify(this.fixes.get(this.model()) ?? {})}:${durationSec}:${aspectRatio}`)?.credits ?? null; }
  async warmCosts(durations: number[] = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]) {
    if (this.warming) return this.warming;
    this.warming = (async () => { for (const d of durations) { if (this.status.state !== 'ready') break; try { await this.cost(d); } catch { /* estimates are best effort */ } } })().finally(() => { this.warming = null; });
    return this.warming;
  }

  /**
   * A job of this account that started between `from` and `to` (ms) and is not in `exclude`, from `generate list` (free, read-only):
   * used to pick up a clip whose create reply carried no id. Prefers a job naming the model; null when none is found.
   */
  async findJob(from: number, to: number, exclude: string[] = [], model?: string, signal?: AbortSignal): Promise<string | null> {
    const r = await this.run(['generate', 'list', '--json'], { signal, timeoutMs: 60_000 }).catch(() => null);
    if (!r || r.code !== 0) return null;
    const all = jobsBetween(parseJson(r.stdout), from, to).filter((x) => !exclude.includes(x.id));
    const onModel = model ? all.filter((x) => x.text.includes(model)) : [];
    return (onModel[0] ?? all[0])?.id ?? null;
  }
  /**
   * Make one clip: create the job (its id is handed to `onSubmitted` at once, so a crash resumes this job instead of paying again),
   * wait for it, and return the result URL. A resumed job skips the create step.
   */
  async video(req: { prompt: string; durationSec: number; aspectRatio: string; references: string[] }, signal: AbortSignal | undefined, opts: { resumeId?: string | null; onSubmitted?: (id: string) => void; maxCredits?: number | null; exclude?: string[] } = {}): Promise<{ url: string; jobId: string; credits?: number }> {
    let id = opts.resumeId ?? null;
    const submitAt = Date.now();
    if (!id) {
      let r: Awaited<ReturnType<HiggsfieldCli['run']>> | null = null;
      for (let i = 0; i <= HF_MODEL_CANDIDATES.length * 2; i++) {
        const model = this.model();
        // The owner approved a number of credits for this clip: never send a request that Higgsfield prices above it (this also
        // covers a switch to another model after a plan refusal).
        if (opts.maxCredits != null) {
          const est = await this.cost(req.durationSec, req.aspectRatio, signal);
          if (this.model() !== model) continue; // the cost check itself learned of a plan refusal: start again with the next model
          if (est != null && est > opts.maxCredits + 0.01) throw new OvelleError('bad_request', `Higgsfield prices this clip at ${Math.ceil(est)} credits on ${model}, more than the ${Math.floor(opts.maxCredits)} you approved. Nothing was sent; approve again to continue.`);
        }
        const flags = await this.videoFlags(req, signal); const names = await this.modelParams(signal);
        const refs = !names.size || model.startsWith('seedance') || [...names].some((n) => /image/i.test(n)) ? req.references.slice(0, 9).flatMap((p) => [`--image-references=${p}`]) : [];
        r = await this.run(['generate', 'create', model, ...flags, ...refs, '--json'], { signal, timeoutMs: 5 * 60_000 });
        if (r.code === -2) throw new OvelleError('cancelled', 'Cancelled');
        if (r.code !== 0 && PLAN_REFUSAL.test(`${r.stderr}\n${r.stdout}`) && this.blockForPlan(model)) continue; // refused before anything ran: free
        if (r.code !== 0 && this.learnFixes(model, `${r.stderr}\n${r.stdout}`)) continue; // a value the model does not allow (e.g. 1080p): use an allowed one
        break;
      }
      if (!r) throw new OvelleError('bad_request', 'No Higgsfield video model was tried');
      if (r.code !== 0) throw cliError(r, 'video');
      id = findJobId(parseJson(r.stdout), r.stdout);
      // No id in the reply: look the job up in the account's recent jobs (started in the last few minutes, on this model, not one
      // another clip already took) instead of losing a job that is running and paid for.
      if (!id) id = await this.findJob(submitAt - 60_000, Date.now() + 60_000, opts.exclude ?? [], this.model(), signal);
      if (!id) throw new OvelleError('invalid_response', `Higgsfield accepted the video request but did not say which job it started (it may have been charged). Reply: ${redact(r.stdout.replace(/\s+/g, ' ').slice(0, 300))}`);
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
    // What this clip really cost: from the job if Higgsfield says, else the price of the model it ran on (live test: Mini charged 5
    // credits while the ledger kept the 60 estimated for Seedance 2.0).
    const said = findNumber(j, /^(credits?_?(used|spent|cost|charged)?|cost_credits)$/i);
    const credits = said != null && said >= 0 ? said : this.cachedCost(req.durationSec, req.aspectRatio);
    return { url, jobId: id, credits: credits ?? undefined };
  }
}

/** What the studio needs from a Higgsfield video source: the local connector, or the hosted per-user sign-in. */
export interface HfVideoSource {
  /** true: the local connector cannot run here (shared hosted server). */ hosted(): boolean;
  readonly status: HfStatus;
  readyToken(): string | null;
  refresh(maxAgeMs?: number): Promise<HfStatus>;
  cost(durationSec: number, aspectRatio?: string, signal?: AbortSignal): Promise<number | null>;
  cachedCost(durationSec: number, aspectRatio?: string): number | null;
  warmCosts(): Promise<void>;
  /** Optional: find a job that started in a time window (to pick up a clip whose job id was lost). */
  findJob?(from: number, to: number, exclude?: string[], model?: string, signal?: AbortSignal): Promise<string | null>;
  video(req: { prompt: string; durationSec: number; aspectRatio: string; references: string[] }, signal: AbortSignal | undefined, opts?: { resumeId?: string | null; onSubmitted?: (id: string) => void; maxCredits?: number | null; exclude?: string[] }): Promise<{ url: string; jobId: string; credits?: number }>;
}

/** One per process (the CLI's sign-in belongs to the computer, not to an Ovelle account). */
export const higgsfieldCli = new HiggsfieldCli();
