#!/usr/bin/env node
/**
 * Generate Foundry's visual assets with Google's Gemini image API (Imagen) from scripts/assets/gemini-assets.json.
 *
 *   node scripts/assets/generate.mjs                  # dry run: prints every prompt, calls nothing
 *   node scripts/assets/generate.mjs --models         # lists the image models your key can use
 *   node scripts/assets/generate.mjs --yes            # generates every asset that does not exist yet
 *   node scripts/assets/generate.mjs --yes --only hero-storefront,portrait-mira
 *   node scripts/assets/generate.mjs --yes --force    # regenerate even if the file exists
 *
 * Each image is a paid call billed to your Google account, so nothing is generated without --yes.
 * The key is read from GEMINI_API_KEY. In a Claude Code cloud session the key can instead be saved as a network
 * secret for generativelanguage.googleapis.com; the proxy adds it as a Bearer token, so no variable is needed.
 * Uses Gemini's OpenAI-compatible endpoint, which accepts the API key as a Bearer token.
 * Output: apps/web/public/site/assets/gen/<id>.webp (+ gen/generated.json with the prompt and model of each file).
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const inv = JSON.parse(readFileSync(path.join(root, 'scripts/assets/gemini-assets.json'), 'utf8'));
const outDir = path.join(root, 'apps/web/public/site/assets/gen');
const logPath = path.join(outDir, 'generated.json');
const BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';
const MODEL = process.env.GEMINI_IMAGE_MODEL || 'imagen-3.0-generate-002';

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const only = (() => { const i = args.indexOf('--only'); return i >= 0 ? new Set(args[i + 1].split(',')) : null; })();
const headers = { 'content-type': 'application/json', ...(process.env.GEMINI_API_KEY ? { authorization: `Bearer ${process.env.GEMINI_API_KEY}` } : {}) };

/** The full prompt sent for one asset: house style first, so every image shares one art direction. */
export function fullPrompt(a) {
  return [a.prompt, `Composition: ${a.composition}`, `Lighting: ${a.lighting}`, `Aspect ratio ${a.aspect}.`, inv.styles[a.style],
    a.cutout ? 'Plain flat single-colour background so the subject can be cut out cleanly.' : ''].filter(Boolean).join(' ');
}

async function listModels() {
  const r = await fetch(`${BASE}/models`, { headers });
  if (!r.ok) throw new Error(`models: HTTP ${r.status} ${await r.text()}`);
  const ids = (await r.json()).data.map((m) => m.id).filter((id) => /imagen|image/i.test(id));
  console.log(ids.length ? ids.join('\n') : 'No image models listed for this key.');
}

async function generate(a) {
  const r = await fetch(`${BASE}/images/generations`, { method: 'POST', headers, body: JSON.stringify({ model: MODEL, prompt: fullPrompt(a), n: 1, response_format: 'b64_json' }) });
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 400)}`);
  const b64 = (await r.json()).data?.[0]?.b64_json;
  if (!b64) throw new Error('response had no image');
  const raw = path.join(outDir, `${a.id}.raw.png`), out = path.join(outDir, `${a.id}.webp`);
  writeFileSync(raw, Buffer.from(b64, 'base64'));
  // Resize to the target width and encode WebP q80 (ffmpeg is already a Foundry dependency for media work).
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-vf', `scale='min(${a.width},iw)':-2`, '-c:v', 'libwebp', '-quality', '80', out]);
  rmSync(raw);
  return out;
}

const todo = inv.assets.filter((a) => (!only || only.has(a.id)) && (flag('--force') || !existsSync(path.join(outDir, `${a.id}.webp`))));
if (flag('--models')) { try { await listModels(); process.exit(0); } catch (e) { console.error(`${e.message.slice(0, 300)}\nIs the Gemini key set (GEMINI_API_KEY, or a network secret for generativelanguage.googleapis.com)?`); process.exit(1); } }
if (!flag('--yes')) {
  for (const a of todo) console.log(`\n## ${a.id} (${a.aspect}, ${a.width}px) → ${a.use}\n${fullPrompt(a)}`);
  console.log(`\nDry run: ${todo.length} image(s) would be generated with ${MODEL}. Each is a paid call on your Google account. Re-run with --yes to generate.`);
  process.exit(0);
}
mkdirSync(outDir, { recursive: true });
const log = existsSync(logPath) ? JSON.parse(readFileSync(logPath, 'utf8')) : {};
let ok = 0, failed = 0;
for (const a of todo) {
  process.stdout.write(`${a.id} … `);
  try {
    const out = await generate(a);
    log[a.id] = { file: path.relative(root, out), model: MODEL, generatedAt: new Date().toISOString(), promptSha256: createHash('sha256').update(fullPrompt(a)).digest('hex').slice(0, 16), use: a.use };
    writeFileSync(logPath, JSON.stringify(log, null, 2));
    ok++; console.log('done');
  } catch (e) { failed++; console.log(`failed: ${e.message}`); }
}
console.log(`\n${ok} generated, ${failed} failed, ${inv.assets.length - todo.length} skipped (already exist). Log: ${path.relative(root, logPath)}`);
process.exit(failed ? 1 : 0);
