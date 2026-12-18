import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Ovelle } from '../src/core.js';
import { loadConfig } from '../src/config.js';
import type { Mailer } from '../src/tools/mailer.js';
import type { MockAdapter } from '../src/providers/mock.js';
import type { ChatRequest } from '../src/providers/types.js';
import type { OvelleEvent } from '@ovelle/shared';

export type Responder = string | ((req: ChatRequest, n: number) => string | Promise<string>);
export interface Harness { f: Ovelle; mock: MockAdapter; dir: string; modelId: string; providerId: string; events: OvelleEvent[]; script: Script; sentMail: { from: string; to: string; subject: string; text: string }[]; cleanup(): Promise<void> }

/** Routes mock-model requests to per-agent response queues, by inspecting the system prompt. */
export class Script {
  queues = new Map<string, Responder[]>();
  counts = new Map<string, number>();
  persistent = new Map<string, Responder>();
  fallback: ((req: ChatRequest, key: string) => string) | null = null;
  /** Handler used for every call of `key` once its one-shot queue is empty. */
  persist(key: string, r: Responder) { this.persistent.set(key, r); return this; }
  on(key: string, ...r: Responder[]) { this.queues.set(key, [...(this.queues.get(key) ?? []), ...r]); return this; }
  keyOf(req: ChatRequest): string {
    const sys = req.messages[0]?.content ?? ''; const last = req.messages.at(-1)?.content ?? '';
    if (sys.includes('PLANNING a workflow')) return 'plan';
    if (sys.includes('impartial evaluator')) return 'judge';
    if (sys.includes('RUBRIC JUDGE')) return 'rubric';
    if (sys.includes('HOOK WRITER')) return 'hooks';
    if (sys.includes('ROUGH, ORIGINAL')) return 'ideas';
    if (sys.includes('The owner already has an idea')) return 'refine';
    if (sys.includes('finished scripts for the same brief')) return 'compare';
    if (sys.includes('VISION CHECK')) return 'vision';
    if (sys.includes('PARTIAL EDIT')) return 'edit';
    if (sys.includes('WEEKLY PLAN')) return 'weekplan';
    if (last.includes('Decide: reassign')) return 'diagnose';
    if (sys.includes('The owner is speaking to you directly')) return `chat:${(sys.match(/You are (\w+),/)?.[1] ?? '').toLowerCase()}`;
    if (sys.includes('A colleague is asking you')) return `consult:${(sys.match(/You are (\w+),/)?.[1] ?? '').toLowerCase()}`;
    return (sys.match(/You are (\w+),/)?.[1] ?? 'unknown').toLowerCase();
  }
  handler = async (req: ChatRequest): Promise<string> => {
    const key = this.keyOf(req);
    const n = (this.counts.get(key) ?? 0) + 1; this.counts.set(key, n);
    const q = this.queues.get(key);
    const next = q?.shift() ?? this.persistent.get(key);
    if (next === undefined) { if (this.fallback) return this.fallback(req, key); throw new Error(`No scripted response for "${key}" (call ${n})`); }
    return typeof next === 'function' ? next(req, n) : next;
  };
}

export async function makeHarness(opts: { mailer?: Mailer; cfg?: Record<string, unknown> } = {}): Promise<Harness> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-test-'));
  const sentMail: Harness['sentMail'] = [];
  const mailer: Mailer = opts.mailer ?? { configured: () => true, async send(m) { sentMail.push(m); return { messageId: `<test-${sentMail.length}@ovelle>` }; } };
  const cfg = loadConfig({ dataDir: dir, dbPath: path.join(dir, 'ovelle.db'), workspaceDir: path.join(dir, 'workspace'), masterKey: 'test-master-key', enableMockProvider: true, allowPrivateNetworks: true, ...opts.cfg });
  const f = new Ovelle(cfg, { mailer });
  f.presence.dwellMs = 1; f.presence.celebrateMs = 1;
  const fast = { baseDelayMs: 1, maxDelayMs: 4, jitter: false };
  f.engine.retryPolicy = fast; f.gateway.retry = fast;
  const p = f.providers.create({ kind: 'mock', name: 'Mock' });
  const m = f.providers.createModelConfig({ providerId: p.id, model: 'mock-model', inputPricePerM: 1, outputPricePerM: 2 });
  f.settings.patch({ defaultModelConfigId: m.id });
  const mock = f.providers.mock()!;
  const script = new Script(); studioDefaults(script); mock.handler = script.handler;
  const events: OvelleEvent[] = [];
  f.bus.subscribe((e) => events.push(e));
  return { f, mock, dir, modelId: m.id, providerId: p.id, events, script, sentMail, cleanup: async () => { await f.stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

export const J = (o: unknown) => JSON.stringify(o);
const userText = (req: ChatRequest) => req.messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
/** Neutral studio defaults: the rubric judge scores every candidate equally; the hook writer offers 10 plain hooks per concept. */
export function studioDefaults(script: Script) {
  script.persist('rubric', (req) => J({ scores: [...new Set(userText(req).match(/\[C\d+\]/g) ?? [])].map((x) => ({ id: x.slice(1, -1), hook: 6, originality: 6, brand_fit: 6, evidence: 6, feasibility: 6, audience: 6, why: 'even' })) }));
  script.persist('hooks', (req) => J({ concepts: [...new Set(userText(req).match(/\[S\d+\]/g) ?? [])].map((x) => ({ id: x.slice(1, -1), hooks: Array.from({ length: 10 }, (_, i) => `Plain test opening number ${i + 1} here`) })) }));
  return script;
}
export const final = (result: string, summary = 'done', extra: Record<string, unknown> = {}) => J({ action: 'final', result, summary, ...extra });
export const tool = (name: string, args: Record<string, unknown>) => J({ thought: 'using tool', action: 'tool', tool: name, args });
export const plan = (tasks: Record<string, unknown>[], title = 'Test plan') => J({ title, summary: 'A test plan.', tasks });
export const LONG = (s: string) => `${s} — ${'detailed analysis '.repeat(4)}`;

export async function waitFor<T>(fn: () => T | undefined | false | null, timeoutMs = 10_000, label = 'condition'): Promise<T> {
  const t0 = Date.now();
  for (;;) { const v = fn(); if (v) return v as T; if (Date.now() - t0 > timeoutMs) throw new Error(`Timed out waiting for ${label}`); await new Promise((r) => setTimeout(r, 10)); }
}
export async function waitWorkflow(h: Harness, id: string, status: string | string[], timeoutMs = 15_000) {
  const want = Array.isArray(status) ? status : [status];
  const t0 = Date.now();
  for (;;) {
    const w = h.f.workflows.dto(id);
    if (want.includes(w.status)) return w;
    if (Date.now() - t0 > timeoutMs) throw new Error(`Timed out waiting for workflow ${id} → ${want.join('|')}; now ${w.status}; tasks: ${w.tasks.map((t) => `${t.key}:${t.status}${t.error ? `(${t.error.slice(0, 60)})` : ''}`).join(', ')}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

import { Ovelle as OvelleCls } from '../src/core.js';
import { Script as ScriptCls } from './helpers.js';
/** Re-open the same data dir with a fresh process-like instance (simulates a restart). */
export function reopen(h: Harness, opts: { recover?: boolean } = {}): Harness {
  const mailer = { configured: () => true, async send(m: { from: string; to: string; subject: string; text: string }) { h.sentMail.push(m); return { messageId: `<re-${h.sentMail.length}@ovelle>` }; } };
  const f = new OvelleCls(h.f.cfg, { mailer });
  f.presence.dwellMs = 1; f.presence.celebrateMs = 1;
  const fast = { baseDelayMs: 1, maxDelayMs: 4, jitter: false };
  f.engine.retryPolicy = fast; f.gateway.retry = fast;
  const mock = f.providers.mock()!;
  const script = new ScriptCls(); studioDefaults(script); mock.handler = script.handler;
  const events: OvelleEvent[] = []; f.bus.subscribe((e) => events.push(e));
  const nh: Harness = { ...h, f, mock, script, events };
  if (opts.recover !== false) f.start({ presenceTimer: false });
  return nh;
}
/** A mock reply that never arrives until the request is aborted (simulates work in flight when the process dies). */
export const hang = (req: ChatRequest) => new Promise<string>((_, rej) => req.signal?.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true }));
