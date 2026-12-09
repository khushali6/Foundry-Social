import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, json } from './fakeProvider.js';
import { FORMAT_PRESETS, MEDIA_ADAPTERS, MEDIA_ENDPOINTS, MediaGenerator, closestAspect, fitToSize, probe, veoPollMs, hfPollMs } from '../src/media/generation.js';

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const KEY = 'sk-test-SECRETKEY123456';
const saved = { ...MEDIA_ENDPOINTS };
afterEach(() => Object.assign(MEDIA_ENDPOINTS, saved));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'foundry-media-'));
const pngB64 = (w: number, h: number) => { const f = path.join(tmp(), 'x.png'); execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `color=c=blue:s=${w}x${h}`, '-frames:v', '1', f]); return fs.readFileSync(f).toString('base64'); };

describe('format presets', () => {
  it('carries the exact platform dimensions from the spec', () => {
    expect(FORMAT_PRESETS.instagram_portrait).toMatchObject({ width: 1080, height: 1350 });
    expect(FORMAT_PRESETS.instagram_square).toMatchObject({ width: 1080, height: 1080 });
    expect(FORMAT_PRESETS.instagram_story).toMatchObject({ width: 1080, height: 1920 });
    expect(FORMAT_PRESETS.linkedin_landscape).toMatchObject({ width: 1200, height: 627 });
    expect(FORMAT_PRESETS.linkedin_square).toMatchObject({ width: 1200, height: 1200 });
    expect(FORMAT_PRESETS.linkedin_portrait).toMatchObject({ width: 1080, height: 1350 });
  });
  it('picks the closest provider aspect ratio for a placement', () => {
    expect(closestAspect(1080, 1350, ['1:1', '3:4', '4:3', '9:16', '16:9'])).toBe('3:4');
    expect(closestAspect(1200, 627, ['1:1', '3:4', '4:3', '9:16', '16:9'])).toBe('16:9');
    expect(closestAspect(1080, 1920, ['1:1', '2:3', '3:2'])).toBe('2:3');
  });
  it.skipIf(!hasFfmpeg)('crops generated media to the exact placement size', async () => {
    const d = tmp(); const src = path.join(d, 'in.png'); fs.writeFileSync(src, Buffer.from(pngB64(1024, 1536), 'base64'));
    for (const [w, h] of [[1080, 1350], [1200, 627], [1080, 1920]]) { const out = path.join(d, `o-${w}.png`); await fitToSize(src, out, w, h); expect(await probe(out)).toMatchObject({ width: w, height: h }); }
  });
});

describe('capability-based selection', () => {
  it('prefers the owner default, falls back to any configured provider, and names missing keys', () => {
    const keys: Record<string, string> = {};
    const g = new MediaGenerator((k) => keys[k] ?? null, () => false);
    const img = { kind: 'image' as const, prompt: 'x', width: 1080, height: 1350 };
    expect(g.select(img)).toMatchObject({ adapter: null, missing: [{ envKey: 'HIGGSFIELD_API_KEY' }, { envKey: 'OPENAI_API_KEY' }, { envKey: 'GEMINI_API_KEY' }] });
    keys.GEMINI_API_KEY = 'g'; expect(g.select(img).adapter!.id).toBe('gemini-imagen');
    keys.OPENAI_API_KEY = 'o'; expect(g.select(img, 'gemini-imagen').adapter!.id).toBe('gemini-imagen'); expect(g.select(img).adapter!.id).toBe('openai-image');
    // Higgsfield is preferred for images and video, and ElevenLabs for voice, when their keys are set (unless the owner picked a default)
    keys.HIGGSFIELD_API_KEY = 'h'; expect(g.select(img).adapter!.id).toBe('higgsfield-image'); expect(g.select(img, 'openai-image').adapter!.id).toBe('openai-image');
    expect(g.select({ kind: 'video', prompt: 'x', durationSec: 20 }).adapter!.id).toBe('higgsfield-video');
    expect(g.select({ kind: 'audio', prompt: 'x' }).adapter!.id).toBe('openai-tts'); keys.ELEVENLABS_API_KEY = 'e'; expect(g.select({ kind: 'audio', prompt: 'x' }).adapter!.id).toBe('elevenlabs-tts');
    expect(g.providers().find((p) => p.id === 'higgsfield-video')).toMatchObject({ configured: true, enabled: true });
  });
});

describe('media adapters (request shape against a local fake server — not the live APIs)', () => {
  const adapter = (id: string) => MEDIA_ADAPTERS.find((a) => a.id === id)!;
  it.skipIf(!hasFfmpeg)('OpenAI images: bearer auth, size mapped from the placement, base64 decoded', async () => {
    const b64 = pngB64(1024, 1536);
    const srv = await startServer((_r, res) => json(res, 200, { data: [{ b64_json: b64 }] })); MEDIA_ENDPOINTS.openai = srv.url;
    const r = await adapter('openai-image').generate({ kind: 'image', prompt: 'p', width: 1080, height: 1350 }, KEY);
    expect(srv.requests[0]).toMatchObject({ url: '/images/generations', headers: { authorization: `Bearer ${KEY}` }, body: { model: 'gpt-image-1', size: '1024x1536', prompt: 'p' } });
    expect(r).toMatchObject({ mime: 'image/png', width: 1024, height: 1536 }); await srv.close();
  });
  it('Imagen: key header, aspect ratio, filtered output reported as refusal; errors never leak the key', async () => {
    let n = 0; const srv = await startServer((_r, res) => (n++ === 0 ? json(res, 200, { predictions: [] }) : json(res, 402, { error: { message: `billing required for ${KEY}` } }))); MEDIA_ENDPOINTS.gemini = srv.url;
    await expect(adapter('gemini-imagen').generate({ kind: 'image', prompt: 'p', width: 1200, height: 627 }, KEY)).rejects.toMatchObject({ kind: 'invalid_response' });
    expect(srv.requests[0]).toMatchObject({ url: '/models/imagen-4.0-generate-001:predict', headers: { 'x-goog-api-key': KEY }, body: { parameters: { aspectRatio: '16:9' } } });
    const e = await adapter('gemini-imagen').generate({ kind: 'image', prompt: 'p' }, KEY).catch((x) => x);
    expect(e.kind).toBe('quota'); expect(e.message).not.toContain('SECRETKEY'); await srv.close();
  });
  it('Veo: starts a long-running operation, polls until done, downloads the clip', async () => {
    veoPollMs.value = 5; let polls = 0;
    const srv = await startServer((r, res) => {
      if (r.url.endsWith(':predictLongRunning')) return json(res, 200, { name: 'operations/abc' });
      if (r.url === '/operations/abc') return json(res, 200, ++polls < 2 ? { done: false } : { done: true, response: { generateVideoResponse: { generatedSamples: [{ video: { uri: `${MEDIA_ENDPOINTS.gemini}/files/clip.mp4` } }] } } });
      res.writeHead(200, { 'content-type': 'video/mp4' }); res.end(Buffer.from('fake-mp4'));
    }); MEDIA_ENDPOINTS.gemini = srv.url;
    const r = await adapter('gemini-veo').generate({ kind: 'video', prompt: 'p', width: 1080, height: 1920, durationSec: 8 }, KEY);
    expect(srv.requests[0].body).toMatchObject({ parameters: { aspectRatio: '9:16' } }); expect(polls).toBe(2);
    expect(r).toMatchObject({ mime: 'video/mp4', model: 'veo-3.0-generate-001' }); expect(r.bytes.toString()).toBe('fake-mp4'); await srv.close();
  });
  it('Higgsfield: Key auth, submit, poll status, download; references uploaded without credentials; nsfw and failures reported', async () => {
    hfPollMs.value = 5; let polls = 0; let mode: 'ok' | 'nsfw' | 'failed' = 'ok';
    const srv = await startServer((r, res) => {
      const base = MEDIA_ENDPOINTS.higgsfield;
      if (r.url === '/files/generate-upload-url') return json(res, 200, { upload_url: `${base}/storage/put-1`, upload_headers: { 'content-type': 'image/png' }, public_url: `${base}/storage/ref-1.png` });
      if (r.url === '/storage/put-1') { res.writeHead(200); return res.end(); }
      if (r.method === 'POST' && /^\/(bytedance|higgsfield-ai)\//.test(r.url)) return json(res, 200, { request_id: 'req-1', status_url: `${base}/requests/req-1/status` });
      if (r.url === '/requests/req-1/status') {
        if (mode !== 'ok') return json(res, 200, { status: mode, error: mode === 'failed' ? `bad prompt ${KEY}` : undefined });
        if (++polls < 2) return json(res, 200, { status: 'in_progress' });
        return json(res, 200, { status: 'completed', video: { url: `${base}/cdn/clip.mp4` }, images: [{ url: `${base}/cdn/img.jpg` }] });
      }
      if (r.url === '/requests/req-1/cancel') return json(res, 200, {});
      res.writeHead(200); res.end(r.url.endsWith('.mp4') ? Buffer.from('fake-mp4') : Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100)]));
    }); MEDIA_ENDPOINTS.higgsfield = srv.url;
    // text-to-video
    const v = await adapter('higgsfield-video').generate({ kind: 'video', prompt: 'a calm pour', width: 1080, height: 1920, durationSec: 10 }, `Key ${KEY}`);
    const sub = srv.requests.find((x) => x.url === '/bytedance/seedance-2.0/text-to-video')!;
    expect(sub.headers.authorization).toBe(`Key ${KEY}`); // "Key " is not doubled when the owner pasted it
    expect(sub.body).toMatchObject({ prompt: 'a calm pour', duration: 10, aspect_ratio: '9:16', resolution: '1080p', generate_audio: false });
    expect(srv.requests.find((x) => x.url === '/requests/req-1/status')!.headers.authorization).toBe(`Key ${KEY}`);
    expect(polls).toBe(2); expect(v).toMatchObject({ mime: 'video/mp4', durationSec: 10 }); expect(v.bytes.toString()).toBe('fake-mp4');
    expect(srv.requests.find((x) => x.url === '/cdn/clip.mp4')!.headers.authorization).toBeUndefined();
    // reference-to-video: the brand photo is uploaded first, the storage PUT carries no API key
    const ref = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hf-')), 'ref.png'); fs.writeFileSync(ref, Buffer.from('png-bytes'));
    polls = 0; srv.requests.length = 0;
    await adapter('higgsfield-video').generate({ kind: 'video', prompt: 'p', width: 1080, height: 1920, durationSec: 30, references: [{ path: ref, mime: 'image/png' }] }, KEY);
    const put = srv.requests.find((x) => x.url === '/storage/put-1')!; expect(put.method).toBe('PUT'); expect(put.headers.authorization).toBeUndefined(); expect(put.body).toBe('png-bytes');
    expect(srv.requests.find((x) => x.url === '/bytedance/seedance-2.0/reference-to-video')!.body).toMatchObject({ duration: 15, image_urls: [`${srv.url}/storage/ref-1.png`] }); // clamped to the 15 s maximum
    // image (Soul V2)
    polls = 0; srv.requests.length = 0;
    const img = await adapter('higgsfield-image').generate({ kind: 'image', prompt: 'jar on linen', width: 1080, height: 1350 }, KEY);
    expect(srv.requests[0]).toMatchObject({ url: '/higgsfield-ai/soul/v2/standard', body: { aspect_ratio: '3:4', resolution: '1080p', batch_size: 1 } });
    expect(img).toMatchObject({ mime: 'image/jpeg', ext: 'jpg' });
    // filtered and failed generations: clear messages, not charged, key never leaks
    mode = 'nsfw'; await expect(adapter('higgsfield-image').generate({ kind: 'image', prompt: 'p' }, KEY)).rejects.toMatchObject({ kind: 'refusal' });
    mode = 'failed'; const e = await adapter('higgsfield-video').generate({ kind: 'video', prompt: 'p', durationSec: 5 }, KEY).catch((x) => x);
    expect(e.kind).toBe('server'); expect(e.message).toMatch(/not charged/); expect(e.message).not.toContain('SECRETKEY');
    await srv.close();
  });
  it('TTS (OpenAI and ElevenLabs): sends the script text, returns audio bytes', async () => {
    const srv = await startServer((_r, res) => { res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end(Buffer.from('ID3')); });
    MEDIA_ENDPOINTS.openai = srv.url; MEDIA_ENDPOINTS.elevenlabs = srv.url;
    const a = await adapter('openai-tts').generate({ kind: 'audio', prompt: '', text: 'Hello there' }, KEY);
    const b = await adapter('elevenlabs-tts').generate({ kind: 'audio', prompt: '', text: 'Hello there' }, KEY);
    expect(srv.requests[0]).toMatchObject({ url: '/audio/speech', body: { input: 'Hello there', model: 'gpt-4o-mini-tts' } });
    expect(srv.requests[1]).toMatchObject({ headers: { 'xi-api-key': KEY }, body: { text: 'Hello there' } });
    expect(a.mime).toBe('audio/mpeg'); expect(b.bytes.toString()).toBe('ID3'); await srv.close();
  });
});
