import { FFMPEG, withRender } from './renderGate.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type { VisionVerdict } from '@ovelle/shared';
import type { ModelGateway } from '../providers/gateway.js';
import { OvelleError, isAbort } from '../errors.js';
import { UNTRUSTED_RULE } from '../security/untrusted.js';
import { probe } from './generation.js';

const jpeg = (input: string, out: string, at?: number) => withRender(() => new Promise<void>((resolve, reject) => execFile(FFMPEG[0], [...FFMPEG.slice(1), '-hide_banner', '-loglevel', 'error', '-y', ...(at !== undefined ? ['-ss', at.toFixed(2)] : []), '-i', input, '-frames:v', '1', '-vf', 'scale=768:768:force_original_aspect_ratio=decrease', '-q:v', '4', out], { timeout: 60_000 }, (e) => (e ? reject(e) : resolve()))));

/**
 * Vision QA: a vision-capable model looks at the generated image (or two frames of a video) and reports what is actually there —
 * unwanted text or logos, malformed hands or faces, recognisable real people, restricted topics, and whether it matches the brief.
 * A failed check lets the studio re-generate only that slot. When no vision model is configured the asset is marked "not checked";
 * it is never reported as passed.
 */
export async function visionCheck(gateway: ModelGateway, i: { file: string; kind: 'image' | 'video'; intent: string; restrictions: string | null; workflowId: string | null; signal?: AbortSignal; hasFfmpeg: boolean;
  /** UGC: photos of the owner's real product; the check also compares the product shown with them. */ product?: { name: string; photos: string[] };
  /** An earlier shot of the same post that passed: the check also compares person, light and palette with it (one look per post). */ continuity?: { file: string; kind: 'image' | 'video' } | null }): Promise<VisionVerdict> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-vqa-'));
  try {
    const frames: string[] = [];
    if (i.hasFfmpeg) {
      if (i.kind === 'video') { const d = (await probe(i.file)).durationSec ?? 4; for (const [k, t] of [d * 0.25, d * 0.75].entries()) { const f = path.join(dir, `f${k}.jpg`); await jpeg(i.file, f, t); frames.push(f); } }
      else { const f = path.join(dir, 'f.jpg'); await jpeg(i.file, f); frames.push(f); }
    } else if (i.kind === 'image') frames.push(i.file);
    if (!frames.length) return { ok: false, skipped: true, model: null, issues: [], matches: null, note: 'Not checked: FFmpeg is needed to extract video frames' };
    const refs: string[] = [];
    if (i.product && i.hasFfmpeg) for (const [k, p] of i.product.photos.slice(0, 2).entries()) { const f = path.join(dir, `ref${k}.jpg`); try { await jpeg(p, f); refs.push(f); } catch { /* an unreadable reference only weakens the check */ } }
    let cont: string | null = null;
    if (i.continuity && i.hasFfmpeg) { const f = path.join(dir, 'cont.jpg'); try { await jpeg(i.continuity.file, f, i.continuity.kind === 'video' ? 0.5 : undefined); cont = f; } catch { /* no continuity frame only weakens the check */ } }
    const images = [...frames, ...(cont ? [cont] : []), ...refs].map((f) => ({ mime: f.endsWith('.png') ? 'image/png' : 'image/jpeg', data: fs.readFileSync(f).toString('base64') }));
    const order = `\nImage order: ${frames.length} generated ${i.kind === 'video' ? 'frame(s)' : 'image'}${cont ? ', then 1 CONTINUITY image' : ''}${refs.length ? `, then ${refs.length} product REFERENCE photo(s)` : ''}.`;
    const continuity = cont ? `\n(8) The CONTINUITY image is an earlier, accepted shot of the same post. Is the new ${i.kind === 'video' ? 'footage' : 'image'} in the same look: the same person (if a person appears in both), the same light and colour palette? A clearly different person is a major issue; a different light or palette is minor.` : '';
    const product = refs.length ? `\nThe product images are REFERENCE photos of the owner's real product “${i.product!.name}”. (7) Compare: is the product in the generated ${i.kind === 'video' ? 'frames' : 'image'} recognisably the same product (shape, colour, proportions, packaging, label)? A different or redesigned product is a major issue. Lettering printed on the product itself is expected and is not an issue under (1).` : '';
    const sys = `You are Ava, the studio's critic, doing a VISION CHECK of generated ${i.kind === 'video' ? 'video frames' : 'image'} before the owner sees ${i.kind === 'video' ? 'them' : 'it'}.
Report only what you can actually see. Check: (1) any text, letters, captions, watermarks or logos (none were requested); (2) malformed hands, faces, bodies or objects — count the fingers and arms; (3) a recognisable real person or celebrity; (4) anything that touches these restricted topics: ${i.restrictions || 'none'}; (5) unsafe or offensive content; (6) whether it matches the intent; (9) tells that it was generated rather than filmed: waxy or over-smoothed skin, fused or extra fingers, warped or garbled lettering, objects melting into each other, impossible shadows or reflections, a glossy CGI sheen (major only when clearly visible; minor when subtle).
Severity: blocker = must not be published; major = clearly visible flaw; minor = nitpick.
Return JSON {"matches":0.0-1.0,"issues":[{"severity":"blocker|major|minor","detail":"what and where"}]}${order}${continuity}${product}
- ${UNTRUSTED_RULE}`;
    const res = await gateway.call({ agentId: 'ava', workflowId: i.workflowId, purpose: 'studio.vision', json: true, signal: i.signal, messages: [{ role: 'system', content: sys }, { role: 'user', content: `Intent: ${i.intent.slice(0, 1500)}`, images }] });
    let out: { matches?: unknown; issues?: unknown };
    try { out = JSON.parse(res.text.replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/, '').trim().match(/\{[\s\S]*\}/)?.[0] ?? '{}'); } catch { out = {}; }
    const issues = (Array.isArray(out.issues) ? out.issues : []).slice(0, 8).map((x: Record<string, unknown>) => ({ severity: (['blocker', 'major', 'minor'].includes(String(x.severity)) ? x.severity : 'minor') as 'blocker' | 'major' | 'minor', detail: String(x.detail ?? '').slice(0, 300) })).filter((x) => x.detail);
    const matches = typeof out.matches === 'number' ? Math.max(0, Math.min(1, out.matches)) : null;
    const ok = !issues.some((x) => x.severity !== 'minor') && (matches === null || matches >= 0.5);
    return { ok, model: res.model, issues, matches, note: res.cached ? 'Checked (cached answer for an identical file)' : `Checked by ${res.model}` };
  } catch (e) {
    if (isAbort(e) || i.signal?.aborted) throw e;
    const fe = e instanceof OvelleError ? e : null;
    if (fe?.kind === 'budget') throw e;
    return { ok: false, skipped: true, model: null, issues: [], matches: null, note: fe?.kind === 'no_model' ? 'Not checked: no vision model chosen (Settings → Providers → Vision QA, or “Auto”)' : `Not checked: ${(e as Error).message.slice(0, 200)}` };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
