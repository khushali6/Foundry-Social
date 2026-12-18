import { FFMPEG, withRender } from './renderGate.js';
import { guardedFetch } from '../security/outbound.js';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OvelleError } from '../errors.js';
import { httpJson } from '../providers/http.js';
import { redact } from '../security/redact.js';
import { sleep } from '../util/ids.js';

export type MediaKind = 'image' | 'video' | 'audio';

/** Exact output sizes per placement. Generated media is resized/cropped to these, then verified by QA. */
export const FORMAT_PRESETS = {
  instagram_portrait: { platform: 'instagram', label: 'Instagram feed portrait (4:5)', width: 1080, height: 1350 },
  instagram_square: { platform: 'instagram', label: 'Instagram feed square (1:1)', width: 1080, height: 1080 },
  instagram_story: { platform: 'instagram', label: 'Instagram Story / Reel (9:16)', width: 1080, height: 1920 },
  linkedin_landscape: { platform: 'linkedin', label: 'LinkedIn landscape (1.91:1)', width: 1200, height: 627 },
  linkedin_square: { platform: 'linkedin', label: 'LinkedIn square (1:1)', width: 1200, height: 1200 },
  linkedin_portrait: { platform: 'linkedin', label: 'LinkedIn portrait (4:5)', width: 1080, height: 1350 },
  tiktok_vertical: { platform: 'tiktok', label: 'TikTok (9:16)', width: 1080, height: 1920 },
  youtube_short: { platform: 'youtube', label: 'YouTube Short (9:16)', width: 1080, height: 1920 },
} as const;
export type FormatPreset = keyof typeof FORMAT_PRESETS;
export const presetOf = (k: string) => (FORMAT_PRESETS as Record<string, { platform: string; label: string; width: number; height: number }>)[k] ?? null;

/** `references`: local image files (brand photos or an earlier generated key visual) the provider should keep the look of. */
export interface MediaRequest { kind: MediaKind; prompt: string; width?: number; height?: number; durationSec?: number; voice?: string; text?: string; references?: { path: string; mime: string }[] }
export interface MediaResult { bytes: Buffer; mime: string; ext: string; model: string; width?: number; height?: number; durationSec?: number; meta?: Record<string, unknown> }
export interface MediaCapabilities { kind: MediaKind; aspectRatios?: string[]; maxDurationSec?: number; minDurationSec?: number; voices?: string[]; maxChars?: number; /** accepts reference images for visual consistency */ references?: boolean }
export interface MediaProviderInfo { id: string; label: string; kind: MediaKind; envKey: string; configured: boolean; enabled: boolean; note: string; capabilities: MediaCapabilities; estCostUsd: string }

/**
 * Per-call options that make paid generation safe to retry:
 * - idempotencyKey: stable for one attempt of one slot, sent where the provider supports it, so a retried submit is not a second job.
 * - onSubmitted: called with the provider's job id the moment it is known, so it can be stored before we wait for the result.
 * - resumeId: a job id stored by an interrupted run; the adapter polls that job instead of submitting (and paying for) a new one.
 */
export interface GenerateOpts { idempotencyKey?: string; resumeId?: string | null; onSubmitted?: (providerRequestId: string) => void }

export interface MediaAdapter {
  id: string; label: string; kind: MediaKind; envKey: string; capabilities: MediaCapabilities;
  /** false when the adapter exists only as an interface (API not verified in this build). */ enabled: boolean; note: string; estCostUsd: string;
  /** true when an interrupted generation can be picked up again by its provider job id (asynchronous APIs). */ resumable?: boolean;
  generate(req: MediaRequest, key: string, signal?: AbortSignal, opts?: GenerateOpts): Promise<MediaResult>;
  /** Rough USD estimate of one call, used for budget caps (the provider's bill is authoritative). */
  estUsd?(req: MediaRequest): number;
}

const ratio = (w = 1, h = 1) => w / h;
/** Pick the provider-supported aspect ratio closest to the target size (we crop to exact pixels afterwards). */
export function closestAspect(w: number | undefined, h: number | undefined, options: string[]): string {
  const t = ratio(w, h); let best = options[0]; let bd = Infinity;
  for (const o of options) { const [a, b] = o.split(':').map(Number); const d = Math.abs(Math.log(a / b) - Math.log(t)); if (d < bd) { bd = d; best = o; } }
  return best;
}

/* ───────── adapters ───────── */

/** Provider base URLs (overridable so tests can point adapters at a local fake server). */
export const MEDIA_ENDPOINTS = { openai: 'https://api.openai.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta', elevenlabs: 'https://api.elevenlabs.io/v1', higgsfield: 'https://api.higgsfield.ai' };

const openaiImages: MediaAdapter = {
  id: 'openai-image', label: 'OpenAI Images (gpt-image-1)', kind: 'image', envKey: 'OPENAI_API_KEY', enabled: true, estCostUsd: '≈ $0.04–0.25 per image depending on size/quality',
  note: 'Generates at 1024×1024, 1024×1536 or 1536×1024, then Ovelle crops to the exact placement size.',
  capabilities: { kind: 'image', aspectRatios: ['1:1', '2:3', '3:2'], references: true },
  estUsd: () => 0.1,
  async generate(req, key, signal) {
    const ar = closestAspect(req.width, req.height, this.capabilities.aspectRatios!);
    const size = ar === '1:1' ? '1024x1024' : ar === '2:3' ? '1024x1536' : '1536x1024';
    let json: any;
    if (req.references?.length) {
      // Image edits endpoint: the reference images steer subject and style so every slide looks like one shoot.
      const form = new FormData(); form.append('model', 'gpt-image-1'); form.append('prompt', req.prompt); form.append('size', size); form.append('n', '1');
      for (const [i, ref] of req.references.slice(0, 4).entries()) form.append('image[]', new Blob([fs.readFileSync(ref.path)], { type: ref.mime }), `ref-${i}.${ref.mime.split('/')[1] ?? 'png'}`);
      const res = await fetch(`${MEDIA_ENDPOINTS.openai}/images/edits`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: form, signal });
      const text = await res.text();
      if (!res.ok) { const { classifyHttp } = await import('../providers/http.js'); throw new OvelleError(classifyHttp(res.status, text), `OpenAI image edit HTTP ${res.status}: ${redact(text.slice(0, 300), [key])}`, { status: res.status }); }
      json = JSON.parse(text);
    } else json = (await httpJson(`${MEDIA_ENDPOINTS.openai}/images/generations`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-image-1', prompt: req.prompt, size, n: 1 }), signal, timeoutMs: 180_000, secrets: [key] })).json;
    const b64 = json?.data?.[0]?.b64_json; if (!b64) throw new OvelleError('invalid_response', 'OpenAI returned no image data');
    const [w, h] = size.split('x').map(Number);
    return { bytes: Buffer.from(b64, 'base64'), mime: 'image/png', ext: 'png', model: 'gpt-image-1', width: w, height: h, meta: { size, references: req.references?.length ?? 0 } };
  },
};

const geminiImagen: MediaAdapter = {
  id: 'gemini-imagen', label: 'Google Imagen 4 (Gemini API)', kind: 'image', envKey: 'GEMINI_API_KEY', enabled: true, estCostUsd: '≈ $0.02–0.06 per image (check Google pricing)',
  note: 'Generates at the nearest supported aspect ratio, then Ovelle crops to the exact placement size.',
  capabilities: { kind: 'image', aspectRatios: ['1:1', '3:4', '4:3', '9:16', '16:9'], references: false },
  estUsd: () => 0.04,
  async generate(req, key, signal) {
    const aspectRatio = closestAspect(req.width, req.height, this.capabilities.aspectRatios!);
    const model = 'imagen-4.0-generate-001';
    const r = await httpJson(`${MEDIA_ENDPOINTS.gemini}/models/${model}:predict`, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ instances: [{ prompt: req.prompt }], parameters: { sampleCount: 1, aspectRatio } }), signal, timeoutMs: 180_000, secrets: [key] });
    const b64 = r.json?.predictions?.[0]?.bytesBase64Encoded; if (!b64) throw new OvelleError(r.json?.predictions ? 'invalid_response' : 'refusal', 'Imagen returned no image (it may have been filtered)');
    return { bytes: Buffer.from(b64, 'base64'), mime: r.json.predictions[0].mimeType ?? 'image/png', ext: 'png', model, meta: { aspectRatio } };
  },
};

export const veoPollMs = { value: 8000 };
const geminiVeo: MediaAdapter = {
  id: 'gemini-veo', label: 'Google Veo 3 (Gemini API)', kind: 'video', envKey: 'GEMINI_API_KEY', enabled: true, resumable: true, estCostUsd: 'Expensive: priced per second of video (check Google pricing)',
  note: 'Long-running generation (polled). Clips are short (about 8 s); longer scripts are produced as several clips or need a human edit.',
  capabilities: { kind: 'video', aspectRatios: ['16:9', '9:16'], maxDurationSec: 8, minDurationSec: 4, references: true },
  estUsd: () => 0.75 * 8,
  async generate(req, key, signal, opts) {
    const base = MEDIA_ENDPOINTS.gemini; const model = 'veo-3.0-generate-001';
    const aspectRatio = closestAspect(req.width, req.height, this.capabilities.aspectRatios!);
    const op = opts?.resumeId ? { json: { name: opts.resumeId } } : await httpJson(`${base}/models/${model}:predictLongRunning`, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ instances: [{ prompt: req.prompt, ...(req.references?.length ? { image: { bytesBase64Encoded: fs.readFileSync(req.references[0].path).toString('base64'), mimeType: req.references[0].mime } } : {}) }], parameters: { aspectRatio } }), signal, timeoutMs: 60_000, secrets: [key] });
    const name = op.json?.name; if (!name) throw new OvelleError('invalid_response', 'Veo did not return an operation name');
    if (!opts?.resumeId) opts?.onSubmitted?.(name);
    const t0 = Date.now();
    for (;;) {
      if (Date.now() - t0 > 10 * 60_000) throw new OvelleError('timeout', 'Veo generation did not finish within 10 minutes');
      await sleep(veoPollMs.value, signal);
      let st;
      try { st = await httpJson(`${base}/${name}`, { method: 'GET', headers: { 'x-goog-api-key': key }, signal, timeoutMs: 30_000, secrets: [key] }); }
      catch (e) { if (e instanceof OvelleError && ['network', 'server', 'timeout', 'rate_limit'].includes(e.kind)) continue; throw e; } // status reads are safe to retry
      if (st.json?.error) throw new OvelleError('server', `Veo failed: ${redact(JSON.stringify(st.json.error).slice(0, 300), [key])}`);
      if (!st.json?.done) continue;
      const uri = st.json?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri; if (!uri) throw new OvelleError('refusal', 'Veo finished without a video (it may have been filtered)');
      const bytes = await safeDownload(uri, signal, { 'x-goog-api-key': key }, 'the Veo clip', /^https:\/\/[^/]*googleapis\.com\//.test(uri) || uri.startsWith(`${base}/`));
      return { bytes, mime: 'video/mp4', ext: 'mp4', model, meta: { aspectRatio, operation: name } };
    }
  },
};

/**
 * Higgsfield (https://docs.higgsfield.ai). One REST API for many models, asynchronous:
 *   POST {base}/{model-path}  (Authorization: Key <key>)  → { request_id, status_url }
 *   GET  {base}/requests/{id}/status  until completed | failed | nsfw | canceled → images[].url or video.url
 * References are uploaded first: POST /files/generate-upload-url → PUT bytes to upload_url → pass public_url.
 * The key is sent exactly as pasted (the console issues "KEY_ID:KEY_SECRET").
 */
export const hfPollMs = { value: 4000 };

/* ───────── output safety ───────── */
/** What a file really is, from its first bytes (never from the URL or the provider's claim). */
export function sniff(b: Buffer): 'png' | 'jpeg' | 'webp' | 'gif' | 'mp4' | 'mp3' | 'wav' | 'ogg' | null {
  if (b.length < 12) return null;
  if (b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WAVE') return 'wav';
  if (b.toString('latin1', 0, 3) === 'GIF') return 'gif';
  if (b.toString('latin1', 4, 8) === 'ftyp') return 'mp4';
  if (b.toString('latin1', 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  if (b.toString('latin1', 0, 4) === 'OggS') return 'ogg';
  return null;
}
const KIND_OF: Record<string, MediaKind> = { png: 'image', jpeg: 'image', webp: 'image', gif: 'image', mp4: 'video', mp3: 'audio', wav: 'audio', ogg: 'audio' };
/** A provider can answer 200 with an empty file, an HTML error page or the wrong kind of media: refuse it before it is stored or paid for again. */
export function assertMedia(bytes: Buffer, kind: MediaKind, provider: string) {
  const t = sniff(bytes);
  if (!t || KIND_OF[t] !== kind || bytes.length < 64) throw new OvelleError('invalid_response', `${provider} returned ${bytes.length ? `a file that is not a valid ${kind}${t ? ` (looks like ${t})` : ''}` : 'an empty file'}`, { detail: 'invalid_output' });
  return t;
}
/** Hosts a download may never reach: loopback, private ranges, link-local (cloud metadata), and non-https URLs. */
export function isPublicHttps(raw: string): boolean {
  let u: URL; try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local') || !h.includes('.') && !h.includes(':')) return false;
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) { const [a, b] = [Number(v4[1]), Number(v4[2])]; if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) return false; }
  if (h.includes(':') && (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:'))) return false;
  return true;
}
/** Download a provider output: public https only (or the provider's own configured base), size-capped, retried once on a network blip. */
export async function safeDownload(url: string, signal: AbortSignal | undefined, headers: Record<string, string>, what: string, trusted = false, maxBytes = 512 * 1024 * 1024): Promise<Buffer> {
  if (!trusted && !isPublicHttps(url)) throw new OvelleError('invalid_response', `Refused to download ${what} from a non-public address`);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await guardedFetch(url, { headers, signal, redirect: trusted ? 'follow' : 'error' });
      if (!res.ok) throw new OvelleError(res.status === 403 || res.status === 404 || res.status === 410 ? 'invalid_response' : 'server', `Downloading ${what} failed (HTTP ${res.status}${res.status === 403 || res.status === 410 ? ': the link may have expired' : ''})`);
      const len = Number(res.headers.get('content-length') ?? 0); if (len > maxBytes) throw new OvelleError('invalid_response', `${what} is too large (${Math.round(len / 1e6)} MB)`);
      const buf = Buffer.from(await res.arrayBuffer()); if (buf.length > maxBytes) throw new OvelleError('invalid_response', `${what} is too large`);
      return buf;
    } catch (e) {
      if (signal?.aborted || attempt >= 2 || (e instanceof OvelleError && e.kind !== 'server')) throw e instanceof OvelleError ? e : new OvelleError('network', `Downloading ${what} failed: ${(e as Error).message}`);
      await sleep(500, signal);
    }
  }
}
const hfAuth = (key: string) => ({ authorization: `Key ${key.trim().replace(/^Key\s+/i, '')}` });
async function hfUpload(key: string, file: { path: string; mime: string }, signal?: AbortSignal): Promise<string> {
  const mime = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'].includes(file.mime) ? file.mime : 'image/png';
  const u = await httpJson(`${MEDIA_ENDPOINTS.higgsfield}/files/generate-upload-url`, { method: 'POST', headers: { ...hfAuth(key), 'content-type': 'application/json' }, body: JSON.stringify({ content_type: mime }), signal, timeoutMs: 30_000, secrets: [key] });
  const { upload_url: put, upload_headers: headers, public_url: pub } = u.json ?? {};
  if (!put || !pub) throw new OvelleError('invalid_response', 'Higgsfield did not return an upload URL');
  const res = await guardedFetch(put, { method: 'PUT', headers: headers ?? { 'content-type': mime }, body: fs.readFileSync(file.path), signal }); // no API credentials on the storage URL
  if (!res.ok) throw new OvelleError('server', `Uploading the reference image to Higgsfield failed (HTTP ${res.status})`);
  return String(pub);
}
/** Submit, poll to a terminal state, cancel on abort/timeout, return the first output URL. */
async function hfRun(key: string, model: string, body: Record<string, unknown>, pick: (j: any) => string | undefined, label: string, signal?: AbortSignal, limitMs = 15 * 60_000, opts?: GenerateOpts): Promise<{ url: string; requestId: string }> {
  let id = opts?.resumeId ?? undefined;
  if (!id) {
    const sub = await httpJson(`${MEDIA_ENDPOINTS.higgsfield}/${model}`, { method: 'POST', headers: { ...hfAuth(key), 'content-type': 'application/json', 'idempotency-key': opts?.idempotencyKey ?? `ovelle-${Date.now()}-${Math.random().toString(36).slice(2)}` }, body: JSON.stringify(body), signal, timeoutMs: 60_000, secrets: [key] });
    id = sub.json?.request_id as string | undefined; if (!id) throw new OvelleError('invalid_response', `Higgsfield (${label}) did not return a request id`);
    opts?.onSubmitted?.(id); // stored before we wait: a crash from here on resumes this job instead of paying for a new one
  }
  const cancel = () => fetch(`${MEDIA_ENDPOINTS.higgsfield}/requests/${id}/cancel`, { method: 'POST', headers: hfAuth(key) }).catch(() => undefined); // stopping polling alone does not stop a paid generation
  const t0 = Date.now(); let wait = hfPollMs.value;
  try {
    for (;;) {
      if (Date.now() - t0 > limitMs) { await cancel(); throw new OvelleError('timeout', `Higgsfield ${label} did not finish within ${Math.round(limitMs / 60_000)} minutes`); }
      await sleep(wait, signal); wait = Math.min(wait * 1.5, 15_000);
      let st;
      try { st = await httpJson(`${MEDIA_ENDPOINTS.higgsfield}/requests/${id}/status`, { method: 'GET', headers: hfAuth(key), signal, timeoutMs: 30_000, secrets: [key] }); }
      catch (e) { if (e instanceof OvelleError && ['network', 'server', 'timeout', 'rate_limit'].includes(e.kind)) continue; throw e; } // status reads are safe to retry
      const s = st.json?.status;
      if (s === 'completed') { const url = pick(st.json); if (!url) throw new OvelleError('invalid_response', `Higgsfield ${label} finished without an output`); return { url, requestId: id }; }
      if (s === 'nsfw') throw new OvelleError('refusal', `Higgsfield filtered the ${label} as unsafe (not charged). Try a different visual.`, { detail: 'not_charged' });
      if (s === 'failed' || s === 'canceled') throw new OvelleError('server', `Higgsfield ${label} ${s}${st.json?.error ? `: ${redact(String(st.json.error).slice(0, 200), [key])}` : ''} (not charged)`, { detail: 'not_charged' });
    }
  } catch (e) {
    // Cancelled by the owner: stop the paid job too. Shutting down: leave it running; the next start resumes it by id (no new charge).
    if (signal?.aborted && (signal.reason as { message?: string } | undefined)?.message !== 'Shutting down') await cancel();
    throw e;
  }
}
const hfDownload = (url: string, signal?: AbortSignal) => safeDownload(url, signal, {}, 'the Higgsfield output', url.startsWith(`${MEDIA_ENDPOINTS.higgsfield}/`)); // public CDN links; no credentials

const higgsfield: MediaAdapter = {
  id: 'higgsfield-video', label: 'Higgsfield video (Seedance 2.0)', kind: 'video', envKey: 'HIGGSFIELD_API_KEY', enabled: true, resumable: true,
  estCostUsd: 'Billed by Higgsfield per generation (check your plan). Budget estimate used here: ≈ $0.10 per second.',
  note: 'Text-to-video, or reference-to-video when your brand photos / key visual are attached. 4–15 s per clip; longer videos are made from several clips and joined with FFmpeg. Generated without audio, because the voice-over and music are added during assembly.',
  capabilities: { kind: 'video', aspectRatios: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'], maxDurationSec: 15, minDurationSec: 4, references: true },
  estUsd: (req) => 0.1 * Math.min(15, Math.max(4, req.durationSec ?? 5)),
  async generate(req, key, signal, opts) {
    const aspect_ratio = closestAspect(req.width, req.height, this.capabilities.aspectRatios!);
    const duration = Math.round(Math.min(15, Math.max(4, req.durationSec ?? 5)));
    const refs = opts?.resumeId ? [] : (req.references ?? []).slice(0, 9); // a resumed job already has its references
    const image_urls = refs.length ? await Promise.all(refs.map((r) => hfUpload(key, r, signal))) : [];
    const model = image_urls.length || (opts?.resumeId && req.references?.length) ? 'bytedance/seedance-2.0/reference-to-video' : 'bytedance/seedance-2.0/text-to-video';
    const { url, requestId } = await hfRun(key, model, { prompt: req.prompt.slice(0, 4000) || 'A calm product shot', duration, aspect_ratio, resolution: '1080p', generate_audio: false, ...(image_urls.length ? { image_urls } : {}) }, (j) => j?.video?.url, 'video', signal, 15 * 60_000, opts);
    return { bytes: await hfDownload(url, signal), mime: 'video/mp4', ext: 'mp4', model, durationSec: duration, meta: { aspectRatio: aspect_ratio, requestId, references: image_urls.length } };
  },
};

const higgsfieldImage: MediaAdapter = {
  id: 'higgsfield-image', label: 'Higgsfield image (Soul V2)', kind: 'image', envKey: 'HIGGSFIELD_API_KEY', enabled: true, resumable: true,
  estCostUsd: 'Billed by Higgsfield per image (check your plan). Budget estimate used here: ≈ $0.05 per image.',
  note: 'Photographic text-to-image at 1080p, then cropped to the exact placement size.',
  capabilities: { kind: 'image', aspectRatios: ['9:16', '16:9', '4:3', '3:4', '1:1', '2:3', '3:2'], references: false },
  estUsd: () => 0.05,
  async generate(req, key, signal, opts) {
    const aspect_ratio = closestAspect(req.width, req.height, this.capabilities.aspectRatios!);
    const model = 'higgsfield-ai/soul/v2/standard';
    const { url, requestId } = await hfRun(key, model, { prompt: req.prompt.slice(0, 4000) || 'A calm product photograph', aspect_ratio, resolution: '1080p', batch_size: 1 }, (j) => j?.images?.[0]?.url, 'image', signal, 5 * 60_000, opts);
    const bytes = await hfDownload(url, signal); const t = sniff(bytes); const ext = t === 'jpeg' ? 'jpg' : t === 'webp' ? 'webp' : 'png';
    return { bytes, mime: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, ext, model, meta: { aspectRatio: aspect_ratio, requestId } };
  },
};

const openaiTts: MediaAdapter = {
  id: 'openai-tts', label: 'OpenAI text-to-speech', kind: 'audio', envKey: 'OPENAI_API_KEY', enabled: true, estCostUsd: '≈ $0.015 per minute of speech',
  note: 'Voice-over from the approved script.', capabilities: { kind: 'audio', voices: ['alloy', 'ash', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer'], maxChars: 4000 },
  estUsd: (req) => Math.max(0.005, ((req.text ?? req.prompt).length / 900) * 0.015),
  async generate(req, key, signal) {
    const text = (req.text ?? req.prompt).slice(0, 4000); const voice = req.voice && this.capabilities.voices!.includes(req.voice) ? req.voice : 'coral';
    const res = await fetch(`${MEDIA_ENDPOINTS.openai}/audio/speech`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice, input: text, response_format: 'mp3' }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000) });
    if (!res.ok) { const { classifyHttp } = await import('../providers/http.js'); const body = await res.text(); throw new OvelleError(classifyHttp(res.status, body), `OpenAI TTS HTTP ${res.status}: ${redact(body.slice(0, 300), [key])}`); }
    return { bytes: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg', ext: 'mp3', model: 'gpt-4o-mini-tts', meta: { voice } };
  },
};

/** ElevenLabs premade voices offered in the New video screen (the owner's own cloned voices work too, by id). */
export const ELEVENLABS_VOICES: { id: string; label: string }[] = [
  { id: '21m00Tcm4TlvDq8ikWAM', label: 'Rachel: calm, warm' }, { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah: soft, friendly' }, { id: 'cgSgspJ2msm6clMCkdW9', label: 'Jessica: bright, expressive' },
  { id: 'JBFqnCBsd6RMkjVDRZzb', label: 'George: warm, British' }, { id: 'TX3LPaxmHKxFdv7VOQHJ', label: 'Liam: young, upbeat' }, { id: 'nPczCjzI2devNBz1zQrb', label: 'Brian: deep, steady' },
];
export interface WordTime { w: string; t0: number; t1: number }
/** Word start/end times from ElevenLabs' character alignment (whitespace splits words exactly as in the text that was sent). */
export function wordsFromAlignment(a: { characters?: string[]; character_start_times_seconds?: number[]; character_end_times_seconds?: number[] } | null | undefined): WordTime[] {
  const ch = a?.characters ?? []; const st = a?.character_start_times_seconds ?? []; const en = a?.character_end_times_seconds ?? []; const out: WordTime[] = [];
  let cur: WordTime | null = null;
  for (let i = 0; i < ch.length; i++) {
    if (/\s/.test(ch[i])) { if (cur) { out.push(cur); cur = null; } continue; }
    const t0 = Number(st[i] ?? 0), t1 = Number(en[i] ?? t0);
    if (!cur) cur = { w: ch[i], t0, t1 }; else { cur.w += ch[i]; cur.t1 = t1; }
  }
  if (cur) out.push(cur);
  return out.map((x) => ({ w: x.w, t0: +x.t0.toFixed(3), t1: +x.t1.toFixed(3) }));
}
const elevenlabs: MediaAdapter = {
  id: 'elevenlabs-tts', label: 'ElevenLabs text-to-speech', kind: 'audio', envKey: 'ELEVENLABS_API_KEY', enabled: true, estCostUsd: 'Per character (check your ElevenLabs plan)',
  note: 'Voice-over from the approved script, with the time of every word, so captions and cuts land on the words.', capabilities: { kind: 'audio', voices: ELEVENLABS_VOICES.map((v) => v.id), maxChars: 5000 },
  estUsd: (req) => (req.text ?? req.prompt).length * 0.0003,
  async generate(req, key, signal) {
    // Any ElevenLabs voice id works (premade or the owner's own); an OpenAI voice name falls back to the default.
    const voice = req.voice && /^[A-Za-z0-9]{16,40}$/.test(req.voice) ? req.voice : this.capabilities.voices![0];
    const res = await fetch(`${MEDIA_ENDPOINTS.elevenlabs}/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ text: (req.text ?? req.prompt).slice(0, 5000), model_id: 'eleven_multilingual_v2' }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000) });
    if (!res.ok) { const { classifyHttp } = await import('../providers/http.js'); const body = await res.text(); throw new OvelleError(classifyHttp(res.status, body), `ElevenLabs HTTP ${res.status}: ${redact(body.slice(0, 300), [key])}`); }
    if (!(res.headers.get('content-type') ?? '').includes('json')) return { bytes: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg', ext: 'mp3', model: 'eleven_multilingual_v2', meta: { voice } };
    let j: { audio_base64?: string; alignment?: Parameters<typeof wordsFromAlignment>[0] };
    try { j = await res.json() as typeof j; } catch { throw new OvelleError('invalid_response', 'ElevenLabs returned an unreadable reply'); }
    if (!j.audio_base64) throw new OvelleError('invalid_response', 'ElevenLabs returned no audio');
    const words = wordsFromAlignment(j.alignment);
    return { bytes: Buffer.from(j.audio_base64, 'base64'), mime: 'audio/mpeg', ext: 'mp3', model: 'eleven_multilingual_v2', meta: { voice, words: words.length ? words : undefined } };
  },
};

/** Order = preference when the owner has not set a default: Higgsfield for images/video and ElevenLabs for voice, when their keys are set. */
export const MEDIA_ADAPTERS: MediaAdapter[] = [higgsfieldImage, openaiImages, geminiImagen, higgsfield, geminiVeo, elevenlabs, openaiTts];

/* ───────── post-processing ───────── */

const ff = (args: string[], signal?: AbortSignal) => withRender(() => new Promise<string>((resolve, reject) => execFile(FFMPEG[0], [...FFMPEG.slice(1), '-hide_banner', '-loglevel', 'error', '-y', ...args], { signal, timeout: 300_000 }, (e, _o, err) => (e ? reject(new OvelleError('tool_failure', `ffmpeg: ${String(err || e.message).slice(0, 300)}`)) : resolve('')))));
export const probe = (file: string) => new Promise<{ width?: number; height?: number; durationSec?: number }>((resolve) => execFile('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { timeout: 30_000 }, (e, out) => {
  if (e) return resolve({}); try { const j = JSON.parse(out); const s = (j.streams ?? []).find((x: { width?: number }) => x.width) ?? {}; resolve({ width: s.width, height: s.height, durationSec: j.format?.duration ? Number(j.format.duration) : undefined }); } catch { resolve({}); }
}));

/** Scale-to-cover then centre-crop to the exact pixel size of the placement. */
export async function fitToSize(input: string, output: string, width: number, height: number, signal?: AbortSignal) {
  await ff(['-i', input, '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`, ...(output.endsWith('.mp4') ? ['-c:a', 'copy'] : ['-frames:v', '1']), output], signal);
}

/* ───────── service ───────── */

export interface Selection { adapter: MediaAdapter | null; missing: { envKey: string; label: string }[]; reason: string }

/**
 * Free "is this key accepted?" requests (list models / look up a non-existent job — nothing is generated or billed). Only a clear
 * "invalid key" answer counts as bad; timeouts, outages and permission-scoped keys count as "not sure" and never block a start.
 */
export const KEY_CHECKS: Record<string, (key: string) => { url: string; headers: Record<string, string> }> = {
  OPENAI_API_KEY: (k) => ({ url: `${MEDIA_ENDPOINTS.openai}/models`, headers: { authorization: `Bearer ${k}` } }),
  GEMINI_API_KEY: (k) => ({ url: `${MEDIA_ENDPOINTS.gemini}/models?pageSize=1`, headers: { 'x-goog-api-key': k } }),
  ELEVENLABS_API_KEY: (k) => ({ url: `${MEDIA_ENDPOINTS.elevenlabs}/models`, headers: { 'xi-api-key': k } }),
  HIGGSFIELD_API_KEY: (k) => ({ url: `${MEDIA_ENDPOINTS.higgsfield}/requests/00000000-0000-0000-0000-000000000000/status`, headers: hfAuth(k) }),
};
export type KeyVerdict = { status: 'ok' | 'bad' | 'unknown'; detail: string };

export class MediaGenerator {
  constructor(readonly keyOf: (envKey: string) => string | null, private hasFfmpeg: () => boolean, public adapters: MediaAdapter[] = MEDIA_ADAPTERS) {}
  verifyFetch: typeof fetch = (...a) => fetch(...a);
  private keyCache = new Map<string, { at: number; v: KeyVerdict }>();
  async verifyKey(envKey: string): Promise<KeyVerdict> {
    const key = this.keyOf(envKey); const check = KEY_CHECKS[envKey];
    if (!key) return { status: 'bad', detail: 'no key saved' };
    if (!check) return { status: 'unknown', detail: 'no free check for this provider' };
    const id = `${envKey}:${createHash('sha256').update(key).digest('hex').slice(0, 16)}`; const hit = this.keyCache.get(id);
    if (hit && Date.now() - hit.at < (hit.v.status === 'ok' ? 15 * 60_000 : 60_000)) return hit.v;
    let v: KeyVerdict;
    try {
      const { url, headers } = check(key); const res = await this.verifyFetch(url, { headers, signal: AbortSignal.timeout(8_000) }); const text = (await res.text().catch(() => '')).slice(0, 2000);
      if ((res.status === 401 || res.status === 403) && !/permission|scope/i.test(text)) v = { status: 'bad', detail: `HTTP ${res.status}: the key was not accepted` };
      else if (res.status === 400 && /API_KEY_INVALID|API key not valid/i.test(text)) v = { status: 'bad', detail: 'the key is not valid' };
      else if (res.ok || res.status === 404) v = { status: 'ok', detail: 'accepted' };
      else v = { status: 'unknown', detail: `HTTP ${res.status}` };
    } catch (e) { v = { status: 'unknown', detail: `could not reach the provider (${(e as Error).message.slice(0, 80)})` }; }
    this.keyCache.set(id, { at: Date.now(), v }); return v;
  }
  providers(): MediaProviderInfo[] {
    return this.adapters.map((a) => ({ id: a.id, label: a.label, kind: a.kind, envKey: a.envKey, configured: !!this.keyOf(a.envKey), enabled: a.enabled, note: a.note, capabilities: a.capabilities, estCostUsd: a.estCostUsd }));
  }
  /**
   * Capability-based selection: enabled adapters of the right kind whose capabilities fit the request; the owner's preferred provider
   * (Settings → job defaults) wins when it qualifies. When nothing is configured, the result names the keys that would enable one.
   */
  select(req: MediaRequest, preferred?: string | null): Selection {
    const fits = (a: MediaAdapter) => a.kind === req.kind && a.enabled && (req.kind !== 'video' || !req.durationSec || !a.capabilities.minDurationSec || req.durationSec >= a.capabilities.minDurationSec);
    const candidates = this.adapters.filter(fits).sort((a, b) => (a.id === preferred ? -1 : b.id === preferred ? 1 : 0));
    const ready = candidates.find((a) => this.keyOf(a.envKey));
    if (ready) return { adapter: ready, missing: [], reason: ready.id === preferred ? 'Your default for this job type' : `First configured ${req.kind} provider that supports the request` };
    const missing = [...new Map(candidates.map((a) => [a.envKey, { envKey: a.envKey, label: a.label }])).values()];
    return { adapter: null, missing, reason: missing.length ? `No ${req.kind} provider is configured. Add ${missing.map((m) => m.envKey).join(' or ')} in Settings → Integrations.` : `No enabled ${req.kind} provider supports this request.` };
  }
  /** Generate, store and (for images/video) fit to the exact preset size. Returns the stored file and verified dimensions. */
  async generate(adapter: MediaAdapter, req: MediaRequest, outDir: string, baseName: string, signal?: AbortSignal, opts?: GenerateOpts) {
    const key = this.keyOf(adapter.envKey); if (!key) throw new OvelleError('auth', `${adapter.envKey} is not set`);
    const r = await adapter.generate(req, key, signal, opts);
    assertMedia(r.bytes, req.kind, adapter.label); // a 200 with an empty or wrong file is a failure, not an asset
    fs.mkdirSync(outDir, { recursive: true });
    const raw = path.join(os.tmpdir(), `ovelle-gen-${baseName}.${r.ext}`); fs.writeFileSync(raw, r.bytes);
    const final = path.join(outDir, `${baseName}.${r.ext}`);
    let fitted = false;
    try {
      if ((req.kind === 'image' || req.kind === 'video') && req.width && req.height && this.hasFfmpeg()) { await fitToSize(raw, final, req.width, req.height, signal); fitted = true; }
      else fs.copyFileSync(raw, final);
    } finally { fs.rmSync(raw, { force: true }); }
    const dims = this.hasFfmpeg() ? await probe(final) : {};
    if ((req.kind === 'audio' || req.kind === 'video') && this.hasFfmpeg() && !(Number(dims.durationSec) > 0.2)) {
      fs.rmSync(final, { force: true });
      throw new OvelleError('invalid_response', `${adapter.label} returned ${req.kind === 'audio' ? 'audio' : 'a video'} that does not play (no readable length)`, { detail: 'invalid_output' });
    }
    return { file: final, mime: r.mime, model: r.model, fitted, width: dims.width ?? r.width, height: dims.height ?? r.height, durationSec: dims.durationSec ?? r.durationSec, meta: r.meta ?? {}, bytes: fs.statSync(final).size };
  }
}
