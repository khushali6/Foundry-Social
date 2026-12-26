#!/usr/bin/env node
/**
 * Live end-to-end test of the studio video flow against a running Ovelle (npm start / npm run dev).
 *
 *   node scripts/live-test.mjs              # both projects (research, then idea)
 *   node scripts/live-test.mjs --only A     # just one
 *   node scripts/live-test.mjs --voice-only # skip Higgsfield video: research, scripts and voice-over only
 *   node scripts/live-test.mjs --rebuild    # rebuild the latest finished video from its clips and voice-over (free: FFmpeg only)
 *   node scripts/live-test.mjs --fresh      # first remove every "Lumen & Leaf" brand (its projects, briefs, ideas, research
 *                                           # memory), stopping anything still running, then start from scratch (asks first; --yes skips)
 *
 * What it does: finds (or creates) the Lumen & Leaf brand, checks Higgsfield, runs preflight, starts each project,
 * prints every status change (watch the same thing in My AI Team), and STOPS at "Approve production" to ask you in the
 * terminal. Nothing paid is approved without your "y". A project whose estimate would push the run over the $5 total,
 * or over the Higgsfield credits you have, is not offered for approval. After production it saves the final mp4, three
 * frames, ffprobe/loudnorm numbers and a report under live-test/ (git-ignored). It never publishes anything.
 * Video uses fitToCredits: if the clips would cost more Higgsfield credits than you have, Ovelle plans as many 5-second clips as
 * the credits cover and reuses them across the whole script (the approval shows it).
 * Env: OVELLE_URL (default http://127.0.0.1:4777), LIVE_TEST_CAP_USD (default 5).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import readline from 'node:readline/promises';

const BASE = (process.env.OVELLE_URL ?? 'http://127.0.0.1:4777').replace(/\/$/, '');
const CAP_USD = Number(process.env.LIVE_TEST_CAP_USD ?? 5);
const args = process.argv.slice(2);
const ONLY = args.includes('--only') ? String(args[args.indexOf('--only') + 1] ?? '').toUpperCase() : null;
let VOICE_ONLY = args.includes('--voice-only');
const FRESH = args.includes('--fresh'); const YES = args.includes('--yes'); const RETRY_PARTS = args.includes('--retry-parts'); const REBUILD = args.includes('--rebuild');
const RUN = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const OUT = path.resolve('live-test'); fs.mkdirSync(path.join(OUT, 'frames'), { recursive: true });
const log = (...m) => console.log(`[${new Date().toLocaleTimeString()}]`, ...m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

async function api(method, p, body) {
  const res = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', 'x-ovelle-request': '1' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let j; try { j = text ? JSON.parse(text) : null; } catch { j = text; }
  if (!res.ok) { const msg = j?.error?.message ?? j?.message ?? text; const e = new Error(`${method} ${p} → ${res.status}: ${msg}`); e.body = j; throw e; }
  return j;
}
const chosen = (p) => { const c = (p.concepts ?? []).find((x) => x.id === p.script?.conceptId); return p.script ? `${c?.title ?? 'untitled'} — "${p.script.beats?.[0]?.voiceover ?? ''}"` : '(none yet)'; };
const have = (cmd) => { try { execFileSync(cmd, ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } };

const PROJECTS = {
  A: { label: 'A-research', mode: 'research', voice: 'XrExE9yKIg1WjnnlVkGX',
    brief: 'Sparkling cold-brew tea in cans (Lumen & Leaf) as a zero-sugar afternoon drink for people who want something slower than a third coffee' },
  B: { label: 'B-idea', mode: 'idea', voice: 'EXAVITQu4vr4xnSDxMaL',
    brief: '3pm slump at a desk: someone opens a can of Jasmine Dusk instead of a third coffee, and the room slows down' },
};
const request = (p, voiceOnly, budgetUsd, creditCap) => ({
  mode: p.mode, brief: p.brief, platform: 'tiktok', preset: 'tiktok_vertical',
  deliverables: voiceOnly ? ['voiceover'] : ['video', 'voiceover'], durationSec: 15, voice: p.voice,
  ...(voiceOnly ? {} : { shots: 'per_beat', fitToCredits: true }), budgetUsd, ...(creditCap ? { creditCap } : {}), idempotencyKey: `live-test-${RUN}-${p.label}`,
});

const ledger = { usd: 0, credits: 0, creditsStart: null };
const report = { run: RUN, base: BASE, capUsd: CAP_USD, projects: [], failures: [] };

/** --fresh: stop and remove every Lumen & Leaf brand so nothing old (stuck jobs, earlier briefs, cached research) carries over. Other brands are not touched. */
async function freshStart() {
  const { brands } = await api('GET', '/api/brands');
  const old = brands.filter((b) => /lumen/i.test(b.name) && !/\(old [^)]*\)$/.test(b.name)); // archived ones too; renamed leftovers are skipped
  if (!old.length) { log('Fresh start: no earlier Lumen & Leaf brand to remove.'); return; }
  const projects = {};
  for (const b of old) projects[b.id] = await api('GET', `/api/studio/${b.id}/projects`).catch(() => []);
  const n = Object.values(projects).reduce((a, x) => a + (Array.isArray(x) ? x.length : 0), 0);
  log(`Fresh start: found ${old.length} Lumen & Leaf brand(s) with ${n} project(s): ${old.map((b) => `${b.id}${b.status === 'archived' ? ' (archived)' : ''}`).join(', ')}`);
  if (!YES) {
    const ans = (await rl.question(`  Delete these brand(s) with their projects, briefs, ideas and research memory? Other brands are kept. Type "yes": `)).trim().toLowerCase();
    if (ans !== 'yes') throw new Error('Fresh start cancelled: nothing was deleted.');
  }
  for (const b of old) {
    for (const p of Array.isArray(projects[b.id]) ? projects[b.id] : []) {
      if (!['completed', 'failed', 'cancelled', 'rejected'].includes(p.status)) { await api('POST', `/api/studio/${b.id}/projects/${p.id}/cancel`).catch((e) => log(`  could not cancel ${p.id}: ${e.message}`)); log(`  cancelled ${p.id} (was ${p.status})`); }
    }
    // A research run left "running" by an earlier timed-out job blocks deletion: cancel it first.
    const runs = await api('GET', `/api/intel/${b.id}/research/runs`).catch(() => []);
    for (const r of (Array.isArray(runs) ? runs : runs.runs ?? [])) if (['queued', 'running', 'paused'].includes(r.status)) { await api('POST', `/api/intel/${b.id}/research/runs/${r.id}/cancel`).catch((e) => log(`  could not stop research ${r.id}: ${e.message}`)); log(`  stopped research run ${r.id} (was ${r.status})`); }
    let gone = false;
    for (let i = 0; i < 5 && !gone; i++) {
      try { await api('DELETE', `/api/brands/${b.id}`); gone = true; log(`  deleted brand ${b.id}`); }
      catch (e) { if (i < 4) await sleep(3000); else { log(`  could not delete ${b.id} (${e.message}); archiving and renaming it instead`); await api('PATCH', `/api/brands/${b.id}`, { status: 'archived', name: `${b.name} (old ${b.id.slice(-6)})` }).catch((x) => log(`  could not archive ${b.id}: ${x.message}`)); } }
    }
  }
}

async function brand() {
  const { brands } = await api('GET', '/api/brands');
  const found = brands.find((b) => /lumen/i.test(b.name) && b.status !== 'archived');
  if (found) { log(`Brand: ${found.name} (${found.id})`); return found; }
  // An archived brand can still hold the name: rename it out of the way first.
  for (const x of brands.filter((x) => x.name === 'Lumen & Leaf' && x.status === 'archived')) await api('PATCH', `/api/brands/${x.id}`, { name: `Lumen & Leaf (old ${x.id.slice(-6)})` }).then(() => log(`  renamed archived brand ${x.id}`)).catch((e) => log(`  could not rename ${x.id}: ${e.message}`));
  const b = await api('POST', '/api/brands', { name: 'Lumen & Leaf', domain: 'lumen-and-leaf.vercel.app',
    description: 'Sparkling cold-brew tea in 330 ml cans: whole-leaf tea cold brewed for 14 hours, zero sugar, 10-12 calories, 20-30 mg caffeine, lightly carbonated. Not kombucha, not fermented.',
    audience: 'People who want a slower, low-sugar afternoon or evening drink', tone: 'Calm, unhurried, minimalist, lightly poetic',
    products: ['Jasmine Dusk', 'Yuzu Morning', 'Smoked Oolong', 'The Mixed Box'] });
  log(`Brand created: ${b.name} (${b.id})`); return b;
}

async function higgsfield() {
  const st = await api('POST', '/api/studio/higgsfield/check');
  log(`Higgsfield: ${st.state ?? '?'} · plan ${st.plan ?? '?'} · credits ${st.credits ?? '?'}`);
  return st;
}

async function preflight(b, req) {
  const pf = await api('POST', `/api/studio/${b.id}/preflight`, req);
  for (const c of pf.checks ?? []) log(`  preflight ${c.status.padEnd(7)} ${c.label}: ${c.detail}`);
  log(`  preflight estimate: $${(pf.estUsd ?? 0).toFixed(2)}${pf.estCredits != null ? ` · ≈${Math.ceil(pf.estCredits)} Higgsfield credits (you have ${pf.credits ?? '?'})` : ''}`);
  return pf;
}

/** Which providers / models are resting right now, and why (the provider's own words). */
async function pausedModels() {
  try {
    const { providers } = await api('GET', '/api/gateway/status'); const out = [];
    for (const p of providers ?? []) {
      if (p.breaker?.state && p.breaker.state !== 'closed') out.push(`provider ${p.providerId}: ${p.breaker.state} until ${p.breaker.openUntil ?? '?'} · ${p.breaker.reason ?? p.breaker.kind ?? ''}`);
      for (const m of p.models ?? []) out.push(`${m.model}: ${m.state} until ${m.openUntil ?? '?'} · ${m.reason ?? m.kind ?? ''}`);
    }
    return out;
  } catch (e) { return [`(gateway status unavailable: ${e.message})`]; }
}

/** Where the time went: model calls per step (from the run log), and what research found or why it did not. */
async function diagnose(b, id, why) {
  const out = { why, steps: [], research: null };
  try {
    const rl = await api('GET', `/api/studio/${b.id}/projects/${id}/runlog`);
    out.steps = (rl.steps ?? []).map((x) => ({ step: x.label, calls: x.calls, failed: x.failed, secs: Math.round((x.ms ?? 0) / 1000), avgSecs: x.calls ? +((x.ms ?? 0) / 1000 / x.calls).toFixed(1) : 0, models: x.models, first: x.firstAt, last: x.lastAt }));
  } catch (e) { out.runlogError = e.message; }
  try {
    const p = await api('GET', `/api/studio/${b.id}/projects/${id}`); const r = p.craft?.research ?? null;
    out.research = r ? { status: r.status, facts: r.facts, sources: r.sources, detail: r.detail, stages: (r.stages ?? []).map((x) => ({ stage: x.title ?? x.key, status: x.status, reason: x.reason ?? null })) } : null;
    out.status = p.status; out.stage = p.stage; out.error = p.error;
  } catch (e) { out.projectError = e.message; }
  log(`  ── diagnosis (${why}) ──`);
  if (out.research) {
    log(`  research: ${out.research.status} · ${out.research.facts ?? 0} facts · ${out.research.sources ?? 0} sources`);
    for (const x of out.research.stages) log(`    ${String(x.status).padEnd(10)} ${x.stage}${x.reason ? ` — ${String(x.reason).slice(0, 200)}` : ''}`);
  }
  if (out.steps.length) for (const x of out.steps) log(`    ${x.step.padEnd(32)} calls=${x.calls} failed=${x.failed} total=${x.secs}s avg=${x.avgSecs}s models=${x.models.join(',')}`);
  else log('    no model calls recorded yet');
  try { // every asset that did not come out, with its real error
    const p = await api('GET', `/api/studio/${b.id}/projects/${id}`);
    out.assetErrors = (p.assets ?? []).filter((a) => a.status !== 'ready').map((a) => ({ slot: a.meta?.slot ?? a.kind, status: a.status, provider: a.provider, error: a.error }));
    for (const a of out.assetErrors) log(`  asset ${a.slot}: ${a.status}${a.provider ? ` (${a.provider})` : ''}${a.error ? ` — ${String(a.error).slice(0, 400)}` : ''}`);
  } catch { /* optional */ }
  out.paused = await pausedModels();
  if (out.paused.length) { log('  resting models:'); for (const x of out.paused) log(`    ${x.slice(0, 260)}`); }
  (diagnoses[id] ??= []).push(out);
  return out;
}
const diagnoses = {};

/** Watch a project until `until(p)`: prints every change, a short progress note every 2 minutes without one, and on failure shows
 * the diagnosis and presses Retry (finished work is kept and not paid again), at most `retries` times. */
async function waitFor(b, id, until, retries = 3) {
  let last = ''; let changedAt = Date.now(); let noted = Date.now(); let tries = 0; let waitShown = null;
  for (;;) {
    const p = await api('GET', `/api/studio/${b.id}/projects/${id}`);
    const key = `${p.status}|${p.stage ?? ''}|${(p.assets ?? []).map((a) => a.status).join(',')}`;
    if (key !== last) { last = key; changedAt = noted = Date.now(); log(`  ${p.status}${p.stage ? ` · ${p.stage}` : ''}${p.assets?.length ? ` · assets: ${p.assets.map((a) => `${a.meta?.slot ?? a.kind}=${a.status}`).join(' ')}` : ''}${p.error ? ` · ERROR: ${p.error}` : ''}`); }
    if (/rate-limited|resting/.test(p.stage ?? '') && waitShown !== p.stage) { waitShown = p.stage; for (const x of await pausedModels()) log(`    resting: ${x.slice(0, 260)}`); }
    if (p.status === 'failed' && tries < retries && !until(p, true)) {
      await diagnose(b, id, `failed: ${String(p.error ?? '').slice(0, 120)}`);
      tries++; log(`  Retrying automatically (${tries}/${retries}); what already finished is kept.`);
      try { await api('POST', `/api/studio/${b.id}/projects/${id}/retry`); last = ''; } catch (e) { log(`  Retry refused: ${e.message}`); return p; }
      await sleep(4000); continue;
    }
    if (until(p)) return p;
    if (['paused_budget', 'paused_confirm'].includes(p.status)) log('  Paused at a spending cap. Decide in the app (Create → Projects); this script keeps watching.');
    if (Date.now() - noted > 120_000) {
      noted = Date.now();
      try {
        const rl = await api('GET', `/api/studio/${b.id}/projects/${id}/runlog`); const steps = rl.steps ?? [];
        const cur = steps.slice().sort((x, y) => String(y.lastAt).localeCompare(String(x.lastAt)))[0];
        log(`  …still ${p.status} after ${Math.round((Date.now() - changedAt) / 60000)} min${cur ? ` · latest step: ${cur.label}, ${cur.calls} calls (${cur.failed} failed), avg ${(cur.ms / 1000 / Math.max(1, cur.calls)).toFixed(0)}s, model ${cur.models.at(-1)}` : ' · no model calls yet'}`);
      } catch { /* the note is optional */ }
    }
    await sleep(4000);
  }
}

function measure(file) {
  const m = {};
  try { m.ffprobe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file]).toString()); } catch (e) { m.ffprobeError = String(e.message).slice(0, 300); }
  { // loudnorm prints its JSON on stderr
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8' });
    const err = r.stderr ?? ''; const s = err.lastIndexOf('{');
    if (s >= 0) { try { m.loudnorm = JSON.parse(err.slice(s, err.indexOf('}', s) + 1)); } catch { m.loudnormError = 'unreadable'; } } else m.loudnormError = (r.error?.message ?? err.slice(-300)) || 'no output';
  }
  const dur = Number(m.ffprobe?.format?.duration ?? 0); m.frames = [];
  if (dur > 0) for (const [i, t] of [0.15, 0.5, 0.85].entries()) {
    const f = path.join(OUT, 'frames', `${path.basename(file, '.mp4')}-${i + 1}.jpg`);
    try { execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-ss', String((dur * t).toFixed(2)), '-i', file, '-frames:v', '1', f]); m.frames.push(f); } catch { /* frame is optional */ }
  }
  return m;
}

/** Save the final video (or the voice-over) to live-test/, measure it and print what the report needs. */
async function collect(b, id, rec, p, proj) {
  const final = (proj.assets ?? []).find((a) => a.provider === 'ffmpeg' && a.model === 'assembly' && a.status === 'ready');
  if (final?.url) {
    const file = path.join(OUT, `${RUN}-${p.label}.mp4`);
    const res = await fetch(BASE + final.url); fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
    rec.mp4 = file; rec.assemblyNotes = final.meta?.notes ?? []; rec.captions = final.meta?.captions ?? null; rec.timing = final.meta?.timing ?? null;
    if (have('ffprobe') && have('ffmpeg')) rec.measure = measure(file); else rec.measure = { error: 'ffmpeg/ffprobe not on PATH' };
    log(`  Saved ${file}`);
  } else {
    const audio = (proj.assets ?? []).find((a) => a.kind === 'audio' && a.status === 'ready');
    if (audio?.url) { const file = path.join(OUT, `${RUN}-${p.label}-voiceover.mp3`); const res = await fetch(BASE + audio.url); fs.writeFileSync(file, Buffer.from(await res.arrayBuffer())); rec.voiceoverFile = file; log(`  Saved voice-over ${file}`); }
  }
  // what the report needs, printed so it can be pasted back
  const full = await api('GET', `/api/studio/${b.id}/projects/${id}`).catch(() => proj);
  log('  -- result --');
  log(`  script: ${full.script?.title ?? full.concepts?.find((c) => c.status === 'selected')?.title ?? '?'} v${full.script?.iteration ?? '?'} · caption: ${String(full.script?.caption ?? '').slice(0, 160)}`);
  for (const bt of full.script?.beats ?? []) log(`    ${bt.t0}-${bt.t1}s  VO: ${String(bt.voiceover ?? '').slice(0, 110)}  |  shot: ${String(bt.visual ?? '').slice(0, 90)}`);
  if (full.scripts?.length) log(`  scripts compared: ${full.scripts.map((x) => `${x.title ?? x.id}${x.id === full.script?.id ? ' (chosen)' : ''}`).join(' / ')}`);
  for (const a of full.assets ?? []) log(`  asset ${a.meta?.slot ?? a.kind}: ${a.status} ${a.provider ?? ''} ${a.width ?? ''}x${a.height ?? ''} ${a.durationSec ? Number(a.durationSec).toFixed(2) + 's' : ''}${a.status !== 'ready' && a.error ? ' - ' + a.error : ''}`);
  if (rec.measure) {
    const v = rec.measure.ffprobe?.streams?.find((x) => x.codec_type === 'video');
    log(`  ffprobe: ${Number(rec.measure.ffprobe?.format?.duration ?? 0).toFixed(2)}s, ${v ? `${v.width}x${v.height}` : '?'}, audio ${rec.measure.ffprobe?.streams?.some((x) => x.codec_type === 'audio') ? 'yes' : 'no'}`);
    log(`  loudnorm: ${rec.measure.loudnorm ? JSON.stringify(rec.measure.loudnorm) : rec.measure.loudnormError ?? rec.measure.error ?? '?'}`);
    log(`  frames: ${(rec.measure.frames ?? []).join(' , ')}`);
  }
  if (rec.captions) log(`  captions: ${JSON.stringify(rec.captions).slice(0, 1500)}`);
  if (rec.timing) log(`  word timing: ${JSON.stringify(rec.timing).slice(0, 1500)}`);
  if (rec.assemblyNotes?.length) log(`  assembly notes: ${rec.assemblyNotes.join(' | ').slice(0, 800)}`);
  const rows = await api('GET', `/api/studio/${b.id}/projects/${id}/ledger`).catch(() => []);
  log(`  project spend: $${Number(full.spentUsd ?? 0).toFixed(3)}`);
  for (const r of rows) log(`    ledger ${r.ts} ${r.slot ?? r.kind} ${r.provider} ${r.status} $${Number(r.estUsd ?? 0).toFixed(3)}${r.credits != null ? ` ${r.credits} credits` : ''}${r.requestId ? ' job ' + r.requestId : ''} ${r.note ?? ''}`);
}

async function runProject(b, key) {
  const p = PROJECTS[key]; const rec = { key, label: p.label, voiceOnly: VOICE_ONLY };
  report.projects.push(rec);
  log(`\n━━ Project ${p.label} (${p.mode}) ━━`);
  try { // which AI models Ovelle can use: a common surprise is that only a slow local model is left
    const pv = await api('GET', '/api/providers'); const byP = {};
    for (const m of pv.models ?? []) (byP[m.providerId] ??= []).push(m.model);
    for (const x of pv.providers ?? []) log(`AI provider: ${x.name} (${x.kind}) · ${(byP[x.id] ?? []).length} model(s): ${(byP[x.id] ?? []).slice(0, 6).join(', ')}`);
    if (!(pv.providers ?? []).some((x) => x.kind !== 'ollama' && x.kind !== 'elevenlabs' && (byP[x.id] ?? []).length)) log('  ⚠ No cloud AI model is set up, only local ones. On a laptop they are often too slow for research. Add your Groq key in Settings → Providers (models are found automatically).');
  } catch (e) { log(`  (could not list AI providers: ${e.message})`); }
  const hf = VOICE_ONLY ? null : await higgsfield();
  const credits = hf?.credits ?? null; if (ledger.creditsStart == null) ledger.creditsStart = credits;
  const leftUsd = Math.max(0, CAP_USD - ledger.usd);
  if (leftUsd < 0.25) { rec.skipped = `Only $${leftUsd.toFixed(2)} of the $${CAP_USD} cap left`; log(`  Skipped: ${rec.skipped}`); return; }
  const budget = Math.min(2.5, Math.floor(leftUsd * 100) / 100);
  let req = request(p, VOICE_ONLY, budget, credits ?? undefined);
  let pf = await preflight(b, req);
  if (!pf.ok && !VOICE_ONLY) {
    const onlyCredits = (pf.checks ?? []).filter((c) => c.status === 'missing').every((c) => c.id === 'credits');
    if (!onlyCredits) throw new Error('Preflight says something other than credits is missing (see above). Fix it in Settings → Providers and run again.');
    const ans = (await rl.question(`  Not enough Higgsfield credits for video. Run this project as research + scripts + voice-over only (no video)? [y/N] `)).trim().toLowerCase();
    if (ans !== 'y') { rec.skipped = 'Not enough Higgsfield credits; owner chose not to run voice-only'; return; }
    rec.voiceOnly = true; req = request(p, true, budget); pf = await preflight(b, req);
  }
  if (!pf.ok) throw new Error('Preflight still blocks this project (see above).');
  rec.request = req; rec.preflight = { estUsd: pf.estUsd, estCredits: pf.estCredits ?? null, credits: pf.credits ?? null };

  const created = await api('POST', `/api/studio/${b.id}/projects`, req);
  rec.id = created.id; log(`  Started project ${created.id}. Watch it in My AI Team or Create → Projects.`);
  let proj = await waitFor(b, created.id, (x, retrying) => !retrying && ['awaiting_approval', 'completed', 'failed', 'cancelled', 'rejected'].includes(x.status) || ['awaiting_approval', 'completed', 'cancelled', 'rejected'].includes(x.status));
  return approveAndFinish(b, created.id, rec, p, credits, proj);
}

/** From a project waiting for approval: check the caps, ask the owner, produce, then save and measure what came out. */
async function approveAndFinish(b, id, rec, p, credits, proj) {
  if (proj.status !== 'awaiting_approval') { await diagnose(b, id, `stopped: ${proj.status}`); rec.final = proj.status; rec.error = proj.error; report.failures.push(`${p.label}: ${proj.status} before approval: ${proj.error ?? ''}`); return proj; }

  // Approval: re-estimate with the real script, check the run-wide caps, then ask.
  const plan = await api('GET', `/api/studio/${b.id}/projects/${id}/plan`);
  const pf2 = await preflight(b, proj.request);
  const estUsd = plan.reduce((s, x) => s + (x.estUsd ?? 0), 0); const estCredits = pf2.estCredits ?? 0;
  rec.approvalPlan = plan; rec.approvalEstimate = { estUsd, estCredits, spentBeforeApproval: proj.spentUsd };
  log('  Approval plan:'); for (const x of plan) log(`    ${x.slot.padEnd(12)} ${x.kind.padEnd(6)} ${x.source.padEnd(9)} ${x.provider?.label ?? '-'}  $${(x.estUsd ?? 0).toFixed(3)}${x.missing?.length ? `  MISSING ${x.missing.join(',')}` : ''}`);
  log(`  Chosen script: ${chosen(proj)}`);
  // What was considered, and what the critic could not fix: the owner decides with this in front of them.
  const ideas = (proj.concepts ?? []).filter((c) => c.status !== 'rejected');
  const dropped = (proj.concepts ?? []).filter((c) => c.status === 'rejected');
  log(`  Ideas: ${ideas.length} kept, ${dropped.length} dropped`);
  for (const c of ideas.slice(0, 6)) log(`    ${c.status === 'selected' ? '★' : '·'} ${c.title} [${c.archetype}${c.device ? ` · ${c.device}` : ''}]${c.twist ? ` twist: ${c.twist}` : ''}`);
  const last = (proj.iterations ?? []).at(-1); const open = (last?.issues ?? []).filter((x) => x.severity !== 'minor');
  if (open.length) { log(`  ⚠ Still open after ${proj.iterations.length} critique round(s):`); for (const x of open.slice(0, 8)) log(`    [${x.severity}] ${x.area}: ${x.detail}`); log('  Consider answering N and pressing Request changes in the app.'); }
  const blockedClaims = (proj.claims ?? []).filter((c) => !c.supported);
  if (blockedClaims.length) { // production refuses unsupported claims, so approving would only end in "rejected"
    log(`  NOT offering approval: ${blockedClaims.length} unsupported claim(s) are still in the script (${blockedClaims.map((c) => `“${String(c.sentence).slice(0, 60)}”`).join('; ')}). Nothing was spent. Edit the script in the app (Create → Projects) or start a new project.`);
    rec.final = 'blocked_claims'; rec.notApproved = blockedClaims.map((c) => c.sentence); return proj;
  }
  const runUsd = ledger.usd + proj.spentUsd + estUsd;
  const problems = [];
  if (runUsd > CAP_USD) problems.push(`run total would be about $${runUsd.toFixed(2)}, over the $${CAP_USD} cap`);
  if (credits != null && estCredits > credits) problems.push(`needs about ${Math.ceil(estCredits)} credits, you have ${credits}`);
  if (problems.length) { log(`  NOT offering approval: ${problems.join('; ')}. The project stays waiting in the app.`); rec.final = 'left_awaiting_approval'; rec.notApproved = problems; return proj; }
  // Product photos research found on the brand's website: the owner decides whether they may be sent as references (as in the app).
  const site = (await api('GET', `/api/intel/${b.id}/media`).catch(() => [])).filter((m) => m.origin === 'website' && !m.rightsConfirmed);
  if (site.length) {
    log(`  Research found ${site.length} product photo(s) on the brand's website: ${site.map((m) => `${m.filename} (${BASE}/api/intel/${b.id}/media/${m.id}/file)`).join(', ')}`);
    const ok = YES ? 'n' : (await rl.question('  Are these photos of your own product, and may they be sent to Higgsfield as references so the label is copied? [y/N] ')).trim().toLowerCase();
    if (ok === 'y') { for (const m of site) await api('PATCH', `/api/intel/${b.id}/media/${m.id}`, { rightsConfirmed: true }); log('  Confirmed: they guide the product shots.'); rec.productPhotos = site.map((m) => m.filename); }
    else log('  Not confirmed: the product shots keep any label out of focus instead.');
  }
  const ans = (await rl.question(`  Approve production? About $${estUsd.toFixed(2)} media${estCredits ? ` + ≈${Math.ceil(estCredits)} Higgsfield credits` : ''} (run total ≈ $${runUsd.toFixed(2)} of $${CAP_USD}). [y/N] `)).trim().toLowerCase();
  if (ans !== 'y') { log('  Not approved. It stays waiting in the app.'); rec.final = 'left_awaiting_approval'; ledger.usd += proj.spentUsd; return proj; }
  await api('POST', `/api/studio/${b.id}/projects/${id}/decision`, { decision: 'approve', comment: 'Approved by the owner during the live test' });
  log('  Approved. Production, assembly and QA running…');
  proj = await waitFor(b, id, (x, retrying) => !retrying && ['completed', 'failed', 'cancelled', 'rejected'].includes(x.status) || ['completed', 'cancelled', 'rejected'].includes(x.status));
  rec.final = proj.status; rec.error = proj.error; ledger.usd += proj.spentUsd ?? 0;
  if (proj.status !== 'completed') { await diagnose(b, id, `stopped: ${proj.status}`); } else await diagnose(b, id, 'finished');
  if (proj.status !== 'completed') report.failures.push(`${p.label}: ${proj.status}: ${proj.error ?? ''}`);
  for (const a of proj.assets ?? []) if (a.status === 'failed' || a.error) report.failures.push(`${p.label} asset ${a.meta?.slot ?? a.kind} (${a.provider ?? '?'}): ${a.error ?? a.status}`);

  await collect(b, id, rec, p, proj);
  return proj;
}

function writeReport(projects) {
  const lines = [`# Ovelle live test ${RUN}`, '', `Server: ${BASE} · cap $${CAP_USD}`, ''];
  for (const rec of report.projects) {
    const p = projects[rec.key] ?? {};
    lines.push(`## Project ${rec.label}${rec.voiceOnly ? ' (voice-over only, no video)' : ''}`, '');
    if (rec.skipped) { lines.push(`Skipped: ${rec.skipped}`, ''); continue; }
    lines.push(`- Status: **${rec.final ?? p.status ?? '?'}**${rec.error ? ` · error: ${rec.error}` : ''}`);
    lines.push(`- Preflight: $${(rec.preflight?.estUsd ?? 0).toFixed(2)}${rec.preflight?.estCredits != null ? `, ≈${Math.ceil(rec.preflight.estCredits)} credits` : ''}`);
    if (rec.approvalEstimate) lines.push(`- Approval estimate: $${rec.approvalEstimate.estUsd.toFixed(2)} media, ≈${Math.ceil(rec.approvalEstimate.estCredits ?? 0)} credits`);
    lines.push(`- Spent (project): $${(p.spentUsd ?? 0).toFixed(4)}${p.report?.spendUsd != null ? ` · report spendUsd $${p.report.spendUsd.toFixed(4)}` : ''}`);
    lines.push(`- Chosen script: ${chosen(p)}`, `- Scripts compared: ${(p.scripts ?? []).length}`);
    lines.push(`- Assets: ${(p.assets ?? []).map((a) => `${a.meta?.slot ?? a.kind} ${a.status}${a.provider ? ` (${a.provider})` : ''}${a.error ? ` — ${a.error}` : ''}`).join('; ') || 'none'}`);
    if (rec.mp4) {
      const s = rec.measure?.ffprobe?.streams?.find((x) => x.codec_type === 'video');
      lines.push(`- MP4: ${rec.mp4} · ${Number(rec.measure?.ffprobe?.format?.duration ?? 0).toFixed(2)}s · ${s ? `${s.width}x${s.height}` : '?'}`);
      lines.push(`- Loudness: ${rec.measure?.loudnorm ? `${rec.measure.loudnorm.input_i} LUFS integrated, true peak ${rec.measure.loudnorm.input_tp} dBTP` : rec.measure?.loudnormError ?? '?'}`);
      lines.push(`- Captions: ${rec.captions ?? '?'} · timing: ${JSON.stringify(rec.timing)}`, `- Assembly notes: ${(rec.assemblyNotes ?? []).join(' | ') || 'none'}`);
      lines.push(`- Frames: ${(rec.measure?.frames ?? []).join(', ')}`);
    }
    if (rec.voiceoverFile) lines.push(`- Voice-over: ${rec.voiceoverFile}`);
    lines.push('');
  }
  lines.push('## Where the time went', '');
  for (const [pid, list] of Object.entries(diagnoses)) {
    const d = list.at(-1); lines.push(`### ${pid} (${d.why})`, '');
    if (d.research) { lines.push(`- Research: ${d.research.status}, ${d.research.facts ?? 0} facts, ${d.research.sources ?? 0} sources`); for (const x of d.research.stages) lines.push(`  - ${x.status} · ${x.stage}${x.reason ? ` — ${x.reason}` : ''}`); }
    for (const x of d.steps) lines.push(`- ${x.step}: ${x.calls} calls, ${x.failed} failed, ${x.secs}s total, avg ${x.avgSecs}s, ${x.models.join(', ')}`);
    lines.push('');
  }
  lines.push('## Failures', '', ...(report.failures.length ? report.failures.map((f) => `- ${f}`) : ['- none']), '');
  lines.push(`## Spend`, '', `- Run total (projects): $${ledger.usd.toFixed(4)} of $${CAP_USD}`, `- Higgsfield credits at start: ${ledger.creditsStart ?? '?'} · now: ${report.creditsEnd ?? '?'}`, `- Ledger before: ${JSON.stringify(report.spendBefore?.byKind ?? [])}`, `- Ledger after: ${JSON.stringify(report.spendAfter?.byKind ?? [])}`, '');
  fs.writeFileSync(path.join(OUT, `report-${RUN}.md`), lines.join('\n'));
  fs.writeFileSync(path.join(OUT, `report-${RUN}.json`), JSON.stringify({ ...report, diagnoses, full: projects }, null, 2));
  log(`\nReport: ${path.join(OUT, `report-${RUN}.md`)} (full detail in report-${RUN}.json)`);
}

(async () => {
  const projects = {};
  try {
    log(`Ovelle at ${BASE}`); await api('GET', '/api/brands');
    report.spendBefore = await api('GET', '/api/spend').catch(() => null);
    if (FRESH) await freshStart();
    const b = await brand();
    if (RETRY_PARTS) { // re-make only the failed parts of the latest finished project (finished parts are kept and not paid again)
      const list = await api('GET', `/api/studio/${b.id}/projects`); const arr = Array.isArray(list) ? list : list.projects ?? [];
      const target = arr.filter((x) => ['completed', 'awaiting_approval'].includes(x.status)).sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))[0];
      if (!target) throw new Error('No finished or waiting project to retry parts of.');
      const full = await api('GET', `/api/studio/${b.id}/projects/${target.id}`);
      const bad = (full.assets ?? []).filter((a) => ['failed', 'missing_key', 'skipped'].includes(a.status));
      log(`Retry parts of ${target.id}: ${bad.map((a) => `${a.meta?.slot ?? a.kind} (${a.status})`).join(', ') || 'nothing failed'}`);
      const key = (full.request?.mode === 'idea') ? 'B' : 'A'; const p = PROJECTS[key]; const rec = { key, label: `${p.label}-retry`, id: target.id }; report.projects.push(rec);
      if (!bad.length && full.status === 'completed') { // already finished (approved in the app): just save and measure it
        log('  Every part is finished: saving and measuring the final video.'); rec.final = 'completed'; ledger.usd += full.spentUsd ?? 0;
        await collect(b, target.id, rec, p, full); projects[key] = full;
      } else {
      const hf = await higgsfield(); const credits = hf?.credits ?? null; if (ledger.creditsStart == null) ledger.creditsStart = credits;
      ledger.usd += full.spentUsd ?? 0; // already spent on this project counts toward the cap
      if (full.status === 'completed') await api('POST', `/api/studio/${b.id}/projects/${target.id}/retry-parts`, {});
      else log('  It is already waiting for your approval: going straight to it.');
      const proj = await waitFor(b, target.id, (x) => ['awaiting_approval', 'completed', 'failed', 'cancelled', 'rejected'].includes(x.status), 0);
      if (proj.status === 'awaiting_approval') { ledger.usd -= proj.spentUsd ?? 0; await approveAndFinish(b, target.id, rec, p, credits, proj); }
      else log(`  Retry did not reach approval: ${proj.status} ${proj.error ?? ''}`);
      projects[key] = await api('GET', `/api/studio/${b.id}/projects/${target.id}`);
      }
    }
    if (REBUILD) { // rebuild the latest finished video from the parts already made: new captions, timing and loudness; nothing generated or charged
      const list = await api('GET', `/api/studio/${b.id}/projects`); const arr = Array.isArray(list) ? list : list.projects ?? [];
      const target = arr.filter((x) => x.status === 'completed').sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)))[0];
      if (!target) throw new Error('No finished project to rebuild.');
      const before = await api('GET', `/api/studio/${b.id}/projects/${target.id}`);
      const key = before.request?.mode === 'idea' ? 'B' : 'A'; const p = PROJECTS[key]; const rec = { key, label: `${p.label}-rebuild`, id: target.id }; report.projects.push(rec);
      log(`Rebuild ${target.id} (${before.title ?? ''}) from its finished clips and voice-over. Nothing is generated or charged.`);
      await api('POST', `/api/studio/${b.id}/projects/${target.id}/reassemble`, {});
      const waiting = await waitFor(b, target.id, (x) => ['awaiting_approval', 'completed', 'failed'].includes(x.status), 0);
      if (waiting.status !== 'awaiting_approval') throw new Error(`Rebuild did not reach approval: ${waiting.status} ${waiting.error ?? ''}`);
      const appr = await api('GET', '/api/approvals?status=pending').then((l) => (Array.isArray(l) ? l : l.approvals ?? []).find((x) => x.id === waiting.approvalId)).catch(() => null);
      if (appr?.description) log(`  Approval: ${String(appr.description).slice(0, 300)}`);
      const ok = YES ? 'y' : (await rl.question('  Approve the rebuild? It only runs FFmpeg on your computer ($0, 0 credits). [y/N] ')).trim().toLowerCase();
      if (ok !== 'y') { log('  Not approved: the project stays waiting in the app.'); rec.final = 'left_awaiting_approval'; }
      else {
        await api('POST', `/api/studio/${b.id}/projects/${target.id}/decision`, { decision: 'approve' });
        const done = await waitFor(b, target.id, (x) => ['completed', 'failed', 'cancelled'].includes(x.status), 0);
        rec.final = done.status; log(`  ${done.status}${done.error ? ` · ${done.error}` : ''}`);
        ledger.usd += done.spentUsd ?? 0; await collect(b, target.id, rec, p, done); projects[key] = done;
      }
    }
    for (const key of RETRY_PARTS || REBUILD ? [] : ONLY ? [ONLY] : ['A', 'B']) {
      try { const p = await runProject(b, key); if (p?.id) projects[key] = await api('GET', `/api/studio/${b.id}/projects/${p.id}`); }
      catch (e) { report.failures.push(`${PROJECTS[key]?.label ?? key}: ${e.message}`); log(`  FAILED: ${e.message}`); }
    }
    report.spendAfter = await api('GET', '/api/spend').catch(() => null);
    if (!VOICE_ONLY) report.creditsEnd = (await api('POST', '/api/studio/higgsfield/check').catch(() => ({}))).credits ?? null;
  } catch (e) { report.failures.push(e.message); log(`FAILED: ${e.message}`); }
  writeReport(projects); rl.close();
})();
