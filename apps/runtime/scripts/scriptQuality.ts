/**
 * Script quality check: runs the real idea → script tournament → critique → plan pipeline with YOUR model key, then shows exactly
 * what would be handed to Higgsfield for each shot. A stand-in Higgsfield records the requests and never makes a video, so this costs
 * only the text-model calls (cents) and no Higgsfield credits.
 *
 *   GROQ_API_KEY=... npx tsx scripts/scriptQuality.ts --provider groq --model <model id> --brand "Lumen & Leaf" --product "Glow Serum" \
 *     --category skincare --tone "calm, warm" --idea "Show the Glow Serum fitting into busy mornings" [--seconds 15] [--send]
 *
 * --provider: groq | openai | gemini | anthropic (the key is read from that provider's usual environment variable and never printed).
 * --send:     also approve the plan and print the exact request for every shot (still no video, no credits).
 * Writes script-quality-report.md in the current folder. Nothing is published.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { Ovelle } from '../src/core.js';
import { OvelleError } from '../src/errors.js';
import type { HfStatus, HfVideoSource } from '../src/media/higgsfieldCli.js';

const args = new Map<string, string>(); const flags = new Set<string>();
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i]; if (!a.startsWith('--')) continue;
  const n = process.argv[i + 1]; if (n && !n.startsWith('--')) { args.set(a.slice(2), n); i++; } else flags.add(a.slice(2));
}
const need = (k: string) => { const v = args.get(k); if (!v) { console.error(`Missing --${k}. See the usage at the top of scripts/scriptQuality.ts.`); process.exit(2); } return v; };
const provider = need('provider'); const model = need('model');
const KEYS: Record<string, string> = { groq: 'GROQ_API_KEY', openai: 'OPENAI_API_KEY', gemini: 'GEMINI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' };
if (!KEYS[provider]) { console.error('--provider must be one of: ' + Object.keys(KEYS).join(', ')); process.exit(2); }
if (!process.env[KEYS[provider]]) { console.error(`Set ${KEYS[provider]} in your environment first (it is read from there and never printed).`); process.exit(2); }

/** Stands in for Higgsfield: records what it is asked for, never makes a video, never charges. */
class Recorder implements HfVideoSource {
  status: HfStatus = { state: 'ready', detail: 'stand-in (no video is made)', plan: 'basic', credits: 120, checkedAt: 'now', installed: true };
  calls: { prompt: string; durationSec: number; aspectRatio: string; references: number; maxCredits: number | null }[] = [];
  hosted() { return false; }
  readyToken() { return 'stand-in'; }
  async refresh() { return this.status; }
  async cost(sec: number) { return +(sec * 7).toFixed(1); }
  cachedCost(sec: number) { return +(sec * 7).toFixed(1); }
  async warmCosts() { /* a fixed illustrative price: 7 credits per second */ }
  async video(req: { prompt: string; durationSec: number; aspectRatio: string; references: string[] }, _s: AbortSignal | undefined, o: { maxCredits?: number | null } = {}): Promise<{ url: string; jobId: string }> {
    this.calls.push({ prompt: req.prompt, durationSec: req.durationSec, aspectRatio: req.aspectRatio, references: req.references.length, maxCredits: o.maxCredits ?? null });
    throw new OvelleError('server', 'stand-in Higgsfield: no video is made by this check (not charged)', { detail: 'not_charged' });
  }
}

/**
 * Free model tiers allow only a few thousand tokens per minute, and the script tournament sends several large prompts in a row.
 * This check-only wrapper spaces the calls out and waits out 429 answers itself (using the provider's own Retry-After), so a slow
 * free tier finishes instead of tripping the circuit breaker. It only affects this script; the product's protections are untouched.
 * --gap <seconds> sets the minimum space between calls (default 8 for groq, 0 for others). Set 0 to turn it off.
 */
const HOSTS: Record<string, string> = { groq: 'api.groq.com', openai: 'api.openai.com', gemini: 'generativelanguage.googleapis.com', anthropic: 'api.anthropic.com' };
const gapMs = Number(args.get('gap') ?? (provider === 'groq' ? 8 : 0)) * 1000;
{
  const realFetch = globalThis.fetch.bind(globalThis); let last = 0; let chain: Promise<unknown> = Promise.resolve();
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  globalThis.fetch = ((url: RequestInfo | URL, init?: RequestInit) => {
    const host = (() => { try { return new URL(typeof url === 'string' ? url : url instanceof URL ? url.href : url.url).host; } catch { return ''; } })();
    if (host !== HOSTS[provider]) return realFetch(url, init);
    const run = async () => {
      for (let attempt = 0; ; attempt++) {
        const wait = last + gapMs - Date.now(); if (wait > 0) await sleep(wait);
        const res = await realFetch(url, init); last = Date.now();
        if (res.status !== 429 || attempt >= 8) return res;
        const ra = Number(res.headers.get('retry-after')); const ms = Math.min(65_000, (Number.isFinite(ra) && ra > 0 ? ra * 1000 : 20_000) + 1000);
        console.error(`Rate limited by ${provider}; waiting ${Math.round(ms / 1000)} s and retrying (attempt ${attempt + 1}/8)…`); await sleep(ms);
      }
    };
    const p = chain.then(run, run); chain = p.catch(() => undefined); return p;
  }) as typeof fetch;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-script-check-'));
const f = new Ovelle(loadConfig({ dataDir: dir, dbPath: path.join(dir, 'ovelle.db'), workspaceDir: path.join(dir, 'workspace'), masterKey: 'script-check-master-key' }));
try {
  const prov = f.providers.list().find((p) => p.kind === provider) ?? f.providers.create({ kind: provider, name: provider });
  const m = f.providers.createModelConfig({ providerId: prov.id, model, inputPricePerM: 0, outputPricePerM: 0 });
  f.settings.patch({ defaultModelConfigId: m.id });
  const rec = new Recorder();
  const gen = f.intel.generator as unknown as { keyOf: (k: string) => string | null; hf: () => HfVideoSource }; const prev = gen.keyOf;
  gen.keyOf = (k) => (k === 'HIGGSFIELD_CLI' ? 'stand-in' : prev(k)); gen.hf = () => rec;
  (f.intel.studio as unknown as { d: { hf: () => HfVideoSource } }).d.hf = () => rec;
  (f.intel.media as unknown as { ffmpeg: boolean }).ffmpeg = true;
  const brand = f.brands.create({ name: need('brand'), domain: args.get('domain') ?? 'example.test', category: args.get('category') ?? 'general', tone: args.get('tone') ?? 'clear, warm', restrictions: args.get('avoid') ?? '', products: args.get('product') ? [args.get('product')!] : [] } as never);
  const seconds = Number(args.get('seconds') ?? 15);
  const p0 = f.intel.studio.create(brand.id, { brief: need('idea'), platform: 'instagram', preset: 'instagram_story', deliverables: ['video'], durationSec: seconds, shots: 'per_beat', mode: 'idea' } as never);
  console.error('Writing scripts with your model… (this can take a minute or two)');
  await f.intel.jobs.drain(900_000);
  let p = f.intel.studio.get(brand.id, p0.id);
  const out: string[] = []; const L = (s = '') => out.push(s);
  L('# Script quality report'); L();
  L(`Model: ${provider} / ${model}. Project status: **${p.status}**${p.error ? ` — ${p.error}` : ''}. Text-model spend: $${p.spentUsd.toFixed(4)}. No video was made; no Higgsfield credits were used.`); L();
  L('## The idea and the versions Ovelle wrote'); L(`Your idea: ${need('idea')}`);
  for (const v of p.craft?.idea?.versions ?? []) L(`- **${v.title}**${v.original ? ' (yours, as written)' : ''}: ${v.angle ?? ''}${v.changed ? ` — changed: ${v.changed}` : ''}`);
  L(); L('## The script comparison');
  const t = p.craft?.tournament;
  if (t) {
    L(t.note);
    for (const e of t.entries) L(`- ${e.verdict.toUpperCase()} — ${p.concepts.find((c) => c.id === e.conceptId)?.title ?? e.conceptId}: ranks ${JSON.stringify(e.ranks)}${e.why ? `; ${e.why}` : ''}`);
    L(`Judged in two orders: ${t.judged ? 'yes' : 'no'}; consistent: ${t.consistent ? 'yes' : 'no'}.`);
  } else L('No comparison was recorded.');
  L(); L('## The script that goes to approval');
  if (p.script) {
    L(`Length ${p.script.durationSec ?? '?'} s · ${p.script.wordCount} spoken words · estimated speech ${p.script.estSpeechSec} s`); L();
    L('| Time | Shot (what Higgsfield is asked to film) | Voice-over | On screen |'); L('|---|---|---|---|');
    for (const b of p.script.beats) L(`| ${b.t0}–${b.t1} s | ${b.visual} | ${b.voiceover || '—'} | ${b.onScreen || '—'} |`);
    L(); L(`Caption: ${p.script.caption}`); L(`Call to action: ${p.script.cta}`);
    L(); L('### Attention checklist (habits, not a prediction of views)');
    const r = p.script.review;
    if (r) { L(`${r.passed}/${r.total} pass.`); for (const c of r.checks) L(`- ${c.status === 'pass' ? '✓' : c.status === 'fail' ? '✗' : '–'} ${c.label}: ${c.why}${c.fix ? ` (fix: ${c.fix})` : ''}`); }
    L(); L('### Critic notes');
    for (const it of p.iterations) { L(`- Version ${it.n}: ${it.verdict}${it.reason ? ` — ${it.reason}` : ''}`); for (const x of it.issues) L(`  - ${x.severity}/${x.area}: ${x.detail}`); }
  } else L('No script was produced.');
  L(); L('## What Higgsfield would be sent');
  const plan = f.intel.studio.productionPlan(p.request, brand.id, (p.script ?? null) as never).filter((x) => x.slot.startsWith('clip-'));
  L(`${plan.length} clip(s), one per shot, each priced and capped on its own. The price here is an illustrative 7 credits per second; the real price is Higgsfield's own quote at generation time.`);
  for (const x of plan) L(`- ${x.slot}: ${x.sec} s, about ${x.estCredits ?? '?'} credits`);
  if (flags.has('send') && p.status === 'awaiting_approval') {
    f.intel.studio.decide(brand.id, p.id, 'approve'); await f.intel.jobs.drain(120_000); p = f.intel.studio.get(brand.id, p0.id);
    L(); L('### The exact requests handed to the video provider');
    rec.calls.forEach((c, i) => { L(`**Request ${i + 1}** — ${c.durationSec} s, ${c.aspectRatio}, ${c.references} reference image(s), credit cap ${c.maxCredits ?? 'none'}`); L('```'); L(c.prompt); L('```'); });
  } else L('(Run with --send to also approve the plan and print the exact prompt for every shot.)');
  const file = path.resolve('script-quality-report.md'); fs.writeFileSync(file, out.join('\n') + '\n');
  console.log(out.join('\n')); console.error(`\nSaved: ${file}`);
} finally {
  await f.stop();
  fs.rmSync(dir, { recursive: true, force: true });
}
