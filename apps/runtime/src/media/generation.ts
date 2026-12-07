import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FoundryError } from '../errors.js';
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

export interface MediaAdapter {
  id: string; label: string; kind: MediaKind; envKey: string; capabilities: MediaCapabilities;
  /** false when the adapter exists only as an interface (API not verified in this build). */ enabled: boolean; note: string; estCostUsd: string;
  generate(req: MediaRequest, key: string, signal?: AbortSignal): Promise<MediaResult>;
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
export const MEDIA_ENDPOINTS = { openai: 'https://api.openai.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta', elevenlabs: 'https://api.elevenlabs.io/v1' };

const openaiImages: MediaAdapter = {
  id: 'openai-image', label: 'OpenAI Images (gpt-image-1)', kind: 'image', envKey: 'OPENAI_API_KEY', enabled: true, estCostUsd: '≈ $0.04–0.25 per image depending on size/quality',
  note: 'Generates at 1024×1024, 1024×1536 or 1536×1024, then Foundry crops to the exact placement size.',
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
      if (!res.ok) { const { classifyHttp } = await import('../providers/http.js'); throw new FoundryError(classifyHttp(res.status, text), `OpenAI image edit HTTP ${res.status}: ${redact(text.slice(0, 300), [key])}`, { status: res.status }); }
      json = JSON.parse(text);
    } else json = (await httpJson(`${MEDIA_ENDPOINTS.openai}/images/generations`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-image-1', prompt: req.prompt, size, n: 1 }), signal, timeoutMs: 180_000, secrets: [key] })).json;
    const b64 = json?.data?.[0]?.b64_json; if (!b64) throw new FoundryError('invalid_response', 'OpenAI returned no image data');
    const [w, h] = size.split('x').map(Number);
    return { bytes: Buffer.from(b64, 'base64'), mime: 'image/png', ext: 'png', model: 'gpt-image-1', width: w, height: h, meta: { size, references: req.references?.length ?? 0 } };
  },
};

const geminiImagen: MediaAdapter = {
  id: 'gemini-imagen', label: 'Google Imagen 4 (Gemini API)', kind: 'image', envKey: 'GEMINI_API_KEY', enabled: true, estCostUsd: '≈ $0.02–0.06 per image (check Google pricing)',
  note: 'Generates at the nearest supported aspect ratio, then Foundry crops to the exact placement size.',
  capabilities: { kind: 'image', aspectRatios: ['1:1', '3:4', '4:3', '9:16', '16:9'], references: false },
  estUsd: () => 0.04,
  async generate(req, key, signal) {
    const aspectRatio = closestAspect(req.width, req.height, this.capabilities.aspectRatios!);
    const model = 'imagen-4.0-generate-001';
    const r = await httpJson(`${MEDIA_ENDPOINTS.gemini}/models/${model}:predict`, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ instances: [{ prompt: req.prompt }], parameters: { sampleCount: 1, aspectRatio } }), signal, timeoutMs: 180_000, secrets: [key] });
    const b64 = r.json?.predictions?.[0]?.bytesBase64Encoded; if (!b64) throw new FoundryError(r.json?.predictions ? 'invalid_response' : 'refusal', 'Imagen returned no image (it may have been filtered)');
    return { bytes: Buffer.from(b64, 'base64'), mime: r.json.predictions[0].mimeType ?? 'image/png', ext: 'png', model, meta: { aspectRatio } };
  },
};

export const veoPollMs = { value: 8000 };
const geminiVeo: MediaAdapter = {
  id: 'gemini-veo', label: 'Google Veo 3 (Gemini API)', kind: 'video', envKey: 'GEMINI_API_KEY', enabled: true, estCostUsd: 'Expensive: priced per second of video (check Google pricing)',
  note: 'Long-running generation (polled). Clips are short (about 8 s); longer scripts are produced as several clips or need a human edit.',
  capabilities: { kind: 'video', aspectRatios: ['16:9', '9:16'], maxDurationSec: 8, minDurationSec: 4, references: true },
  estUsd: () => 0.75 * 8,
  async generate(req, key, signal) {
    const base = MEDIA_ENDPOINTS.gemini; const model = 'veo-3.0-generate-001';
    const aspectRatio = closestAspect(req.width, req.height, this.capabilities.aspectRatios!);
    const op = await httpJson(`${base}/models/${model}:predictLongRunning`, { method: 'POST', headers: { 'x-goog-api-key': key, 'content-type': 'application/json' }, body: JSON.stringify({ instances: [{ prompt: req.prompt, ...(req.references?.length ? { image: { bytesBase64Encoded: fs.readFileSync(req.references[0].path).toString('base64'), mimeType: req.references[0].mime } } : {}) }], parameters: { aspectRatio } }), signal, timeoutMs: 60_000, secrets: [key] });
    const name = op.json?.name; if (!name) throw new FoundryError('invalid_response', 'Veo did not return an operation name');
    const t0 = Date.now();
    for (;;) {
      if (Date.now() - t0 > 10 * 60_000) throw new FoundryError('timeout', 'Veo generation did not finish within 10 minutes');
      await sleep(veoPollMs.value, signal);
      const st = await httpJson(`${base}/${name}`, { method: 'GET', headers: { 'x-goog-api-key': key }, signal, timeoutMs: 30_000, secrets: [key] });
      if (st.json?.error) throw new FoundryError('server', `Veo failed: ${redact(JSON.stringify(st.json.error).slice(0, 300), [key])}`);
      if (!st.json?.done) continue;
      const uri = st.json?.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri; if (!uri) throw new FoundryError('refusal', 'Veo finished without a video (it may have been filtered)');
      const res = await fetch(uri, { headers: { 'x-goog-api-key': key }, signal }); if (!res.ok) throw new FoundryError('server', `Downloading the Veo clip failed (HTTP ${res.status})`);
      return { bytes: Buffer.from(await res.arrayBuffer()), mime: 'video/mp4', ext: 'mp4', model, meta: { aspectRatio, operation: name } };
    }
  },
};

const higgsfield: MediaAdapter = {
  id: 'higgsfield-video', label: 'Higgsfield (video)', kind: 'video', envKey: 'HIGGSFIELD_API_KEY', enabled: false, estCostUsd: 'unknown',
  note: 'Interface only. The Higgsfield API was not verified in this build, so Foundry will not send requests to it.',
  capabilities: { kind: 'video', aspectRatios: ['9:16', '16:9', '1:1'], maxDurationSec: 10 },
  async generate() { throw new FoundryError('bad_request', 'The Higgsfield adapter is not enabled in this build (API not verified).'); },
};

const openaiTts: MediaAdapter = {
  id: 'openai-tts', label: 'OpenAI text-to-speech', kind: 'audio', envKey: 'OPENAI_API_KEY', enabled: true, estCostUsd: '≈ $0.015 per minute of speech',
  note: 'Voice-over from the approved script.', capabilities: { kind: 'audio', voices: ['alloy', 'ash', 'coral', 'echo', 'fable', 'nova', 'onyx', 'sage', 'shimmer'], maxChars: 4000 },
  estUsd: (req) => Math.max(0.005, ((req.text ?? req.prompt).length / 900) * 0.015),
  async generate(req, key, signal) {
    const text = (req.text ?? req.prompt).slice(0, 4000); const voice = req.voice && this.capabilities.voices!.includes(req.voice) ? req.voice : 'coral';
    const res = await fetch(`${MEDIA_ENDPOINTS.openai}/audio/speech`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice, input: text, response_format: 'mp3' }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000) });
    if (!res.ok) { const { classifyHttp } = await import('../providers/http.js'); const body = await res.text(); throw new FoundryError(classifyHttp(res.status, body), `OpenAI TTS HTTP ${res.status}: ${redact(body.slice(0, 300), [key])}`); }
    return { bytes: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg', ext: 'mp3', model: 'gpt-4o-mini-tts', meta: { voice } };
  },
};

const elevenlabs: MediaAdapter = {
  id: 'elevenlabs-tts', label: 'ElevenLabs text-to-speech', kind: 'audio', envKey: 'ELEVENLABS_API_KEY', enabled: true, estCostUsd: 'Per character (check your ElevenLabs plan)',
  note: 'Voice-over from the approved script.', capabilities: { kind: 'audio', voices: ['21m00Tcm4TlvDq8ikWAM'], maxChars: 5000 },
  estUsd: (req) => (req.text ?? req.prompt).length * 0.0003,
  async generate(req, key, signal) {
    const voice = req.voice ?? this.capabilities.voices![0];
    const res = await fetch(`${MEDIA_ENDPOINTS.elevenlabs}/text-to-speech/${encodeURIComponent(voice)}`, { method: 'POST', headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' }, body: JSON.stringify({ text: (req.text ?? req.prompt).slice(0, 5000), model_id: 'eleven_multilingual_v2' }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(120_000)]) : AbortSignal.timeout(120_000) });
    if (!res.ok) { const { classifyHttp } = await import('../providers/http.js'); const body = await res.text(); throw new FoundryError(classifyHttp(res.status, body), `ElevenLabs HTTP ${res.status}: ${redact(body.slice(0, 300), [key])}`); }
    return { bytes: Buffer.from(await res.arrayBuffer()), mime: 'audio/mpeg', ext: 'mp3', model: 'eleven_multilingual_v2', meta: { voice } };
  },
};

export const MEDIA_ADAPTERS: MediaAdapter[] = [openaiImages, geminiImagen, geminiVeo, higgsfield, openaiTts, elevenlabs];

/* ───────── post-processing ───────── */

const ff = (args: string[], signal?: AbortSignal) => new Promise<string>((resolve, reject) => execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { signal, timeout: 300_000 }, (e, _o, err) => (e ? reject(new FoundryError('tool_failure', `ffmpeg: ${String(err || e.message).slice(0, 300)}`)) : resolve(''))));
export const probe = (file: string) => new Promise<{ width?: number; height?: number; durationSec?: number }>((resolve) => execFile('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { timeout: 30_000 }, (e, out) => {
  if (e) return resolve({}); try { const j = JSON.parse(out); const s = (j.streams ?? []).find((x: { width?: number }) => x.width) ?? {}; resolve({ width: s.width, height: s.height, durationSec: j.format?.duration ? Number(j.format.duration) : undefined }); } catch { resolve({}); }
}));

/** Scale-to-cover then centre-crop to the exact pixel size of the placement. */
export async function fitToSize(input: string, output: string, width: number, height: number, signal?: AbortSignal) {
  await ff(['-i', input, '-vf', `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`, ...(output.endsWith('.mp4') ? ['-c:a', 'copy'] : ['-frames:v', '1']), output], signal);
}

/* ───────── service ───────── */

export interface Selection { adapter: MediaAdapter | null; missing: { envKey: string; label: string }[]; reason: string }

export class MediaGenerator {
  constructor(private keyOf: (envKey: string) => string | null, private hasFfmpeg: () => boolean, public adapters: MediaAdapter[] = MEDIA_ADAPTERS) {}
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
  async generate(adapter: MediaAdapter, req: MediaRequest, outDir: string, baseName: string, signal?: AbortSignal) {
    const key = this.keyOf(adapter.envKey); if (!key) throw new FoundryError('auth', `${adapter.envKey} is not set`);
    const r = await adapter.generate(req, key, signal);
    fs.mkdirSync(outDir, { recursive: true });
    const raw = path.join(os.tmpdir(), `foundry-gen-${baseName}.${r.ext}`); fs.writeFileSync(raw, r.bytes);
    const final = path.join(outDir, `${baseName}.${r.ext}`);
    let fitted = false;
    try {
      if ((req.kind === 'image' || req.kind === 'video') && req.width && req.height && this.hasFfmpeg()) { await fitToSize(raw, final, req.width, req.height, signal); fitted = true; }
      else fs.copyFileSync(raw, final);
    } finally { fs.rmSync(raw, { force: true }); }
    const dims = this.hasFfmpeg() ? await probe(final) : {};
    return { file: final, mime: r.mime, model: r.model, fitted, width: dims.width ?? r.width, height: dims.height ?? r.height, durationSec: dims.durationSec ?? r.durationSec, meta: r.meta ?? {}, bytes: fs.statSync(final).size };
  }
}
