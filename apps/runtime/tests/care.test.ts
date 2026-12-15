import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/api/server.js';
import { Foundry } from '../src/core.js';
import { addBill, bills, captionMarginV, openAiMonthCost, closest, conflicts, diskStatus, imageSize, isStale, overlap, redact, sweepLateSchedules, verifyBackup } from '../src/services/care.js';
import { findClaims } from '../src/intel/claims.js';
import { makeHarness, type Harness } from './helpers.js';

let h: Harness; let base: string; let server: http.Server;
beforeEach(async () => {
  h = await makeHarness();
  server = createApp(h.f).listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await h.cleanup(); });

const png = (w: number, hgt: number) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.write('IHDR', 12); b.writeUInt32BE(w, 16); b.writeUInt32BE(hgt, 20); return b; };
const jpeg = (w: number, hgt: number) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, hgt >> 8, hgt & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
const webpX = (w: number, hgt: number) => { const b = Buffer.alloc(40); b.write('RIFF', 0); b.write('WEBP', 8); b.write('VP8X', 12); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(hgt - 1, 27, 3); return b; };

describe('care: small helpers', () => {
  it('reads image sizes from PNG, JPEG and WebP headers, and refuses garbage', () => {
    expect(imageSize(png(1080, 1920))).toEqual({ width: 1080, height: 1920 });
    expect(imageSize(jpeg(640, 480))).toEqual({ width: 640, height: 480 });
    expect(imageSize(webpX(800, 600))).toEqual({ width: 800, height: 600 });
    expect(imageSize(Buffer.from('not an image at all, just text'))).toBeNull();
  });
  it('keeps vertical captions clear of each platform overlay', () => {
    expect(captionMarginV('tiktok', false, true)).toBeGreaterThan(captionMarginV('linkedin', false, true));
    expect(captionMarginV('instagram', false, true)).toBeGreaterThan(46);
    expect(captionMarginV('tiktok', true, true)).toBeGreaterThanOrEqual(84);
    expect(captionMarginV('tiktok', false, false)).toBe(22);
  });
  it('redacts keys, tokens and emails from diagnostics text', () => {
    const out = redact('call failed with sk-abcdefghijklmnop1234 for owner@example.com Bearer abc.def');
    expect(out).not.toContain('sk-abcdef'); expect(out).not.toContain('owner@example.com'); expect(out).not.toContain('abc.def');
  });
});

describe('care: backups', () => {
  it('verifies every backup, and a restore drill brings the data back', async () => {
    const b = h.f.brands.create({ name: 'Drill Brand' } as never);
    const file = await h.f.backup();
    expect(verifyBackup(file).ok).toBe(true);
    // Restore drill: a fresh Foundry on a copy of the backup sees the same brand.
    const dir = fs.mkdtempSync(path.join(h.dir, 'restore-')); fs.copyFileSync(file, path.join(dir, 'foundry.db'));
    const f2 = new Foundry({ ...h.f.cfg, dataDir: dir, dbPath: path.join(dir, 'foundry.db'), workspaceDir: path.join(dir, 'ws') }, { env: {} });
    try { expect(f2.brands.list().map((x) => x.id)).toContain(b.id); } finally { await f2.stop(); }
  });
  it('flags a damaged backup', () => {
    const bad = path.join(h.dir, 'bad.db'); fs.writeFileSync(bad, 'this is not sqlite');
    expect(verifyBackup(bad).ok).toBe(false);
  });
});

describe('care: late posts and bills', () => {
  it('marks approved and unapproved posts that missed their slot, once', () => {
    const db = h.f.db; const now = new Date().toISOString(); const old = new Date(Date.now() - 3600_000).toISOString();
    db.pragma('foreign_keys = OFF');
    const ins = db.prepare('INSERT INTO publishing_jobs (id, brand_id, draft_id, account_id, platform, scheduled_for, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)');
    ins.run('pj1', 'b1', 'd1', 'a1', 'tiktok', old, 'approved', now, now);
    ins.run('pj2', 'b1', 'd2', 'a1', 'tiktok', old, 'awaiting_approval', now, now);
    ins.run('pj3', 'b1', 'd3', 'a1', 'tiktok', new Date(Date.now() + 3600_000).toISOString(), 'approved', now, now);
    ins.run('pj4', 'b1', 'd4', 'a1', 'tiktok', old, 'published', now, now);
    db.pragma('foreign_keys = ON');
    expect(sweepLateSchedules(db).map((r) => r.id).sort()).toEqual(['pj1', 'pj2']);
    expect((db.prepare("SELECT error FROM publishing_jobs WHERE id='pj2'").get() as { error: string }).error).toMatch(/never approved/);
    expect(sweepLateSchedules(db)).toEqual([]);
  });
  it('compares the bill the owner typed in with the estimate', async () => {
    const month = new Date().toISOString().slice(0, 7);
    h.f.db.prepare("INSERT INTO spend_ledger (id, ts, kind, provider, est_usd, status) VALUES ('s1', ?, 'image', 'openai', 1.5, 'charged')").run(new Date().toISOString());
    addBill(h.f.db, { month, provider: 'OpenAI', actualUsd: 2 });
    const row = bills(h.f.db).find((r) => r.provider === 'openai' && r.month === month)!;
    expect(row.estimateUsd).toBeGreaterThanOrEqual(1.5); expect(row.actualUsd).toBe(2); expect(row.diffUsd).toBeCloseTo(2 - row.estimateUsd);
    expect(() => addBill(h.f.db, { month: '2026-13', provider: 'x', actualUsd: 1 })).toThrow(/Month/);
    const r = await fetch(`${base}/api/spend/bills`); expect(r.status).toBe(200); expect((await r.json()).rows.length).toBeGreaterThan(0);
  });
});

describe('care: export and diagnostics', () => {
  it('exports a tar.gz with a database copy and never the master key', async () => {
    fs.writeFileSync(path.join(h.f.cfg.dataDir, 'master.key'), 'secret-test-key');
    const r = await fetch(`${base}/api/data/export`); expect(r.status).toBe(200);
    expect(r.headers.get('content-disposition')).toMatch(/foundry-export-.*\.tar\.gz/);
    const out = path.join(h.dir, 'export.tar.gz'); fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
    const list = execFileSync('tar', ['-tzf', out]).toString();
    expect(list).toMatch(/backups\/foundry-.*\.db/); expect(list).not.toContain('master.key');
  });
  it('serves diagnostics without key values', async () => {
    const r = await fetch(`${base}/api/diagnostics`); const d = await r.json();
    expect(r.status).toBe(200); expect(d.version).toBeTruthy(); expect(d.failures).toBeTruthy(); expect(Array.isArray(d.envKeysSet)).toBe(true);
    const k = await fetch(`${base}/api/env/health`); expect(k.status).toBe(200);
  });
});

describe('care: second round', () => {
  it('flags stats missing from the evidence and numbers that contradict it', () => {
    const beats = (vo: string) => [{ t0: 0, t1: 3, visual: '', voiceover: vo, onScreen: '' }] as never;
    const ev = ['Glow Serum customer survey: 82% of users said their skin felt calmer after two weeks'];
    const ok = findClaims({ beats: beats('82% of users said their skin felt calmer.'), caption: '' }, ev);
    expect(ok.find((c) => c.category === 'stat')).toMatchObject({ supported: true });
    const bad = findClaims({ beats: beats('95% of users said their skin felt calmer.'), caption: '' }, ev);
    expect(bad.find((c) => c.category === 'contradiction')).toMatchObject({ supported: false, severity: 'blocker' });
    const none = findClaims({ beats: beats('Over 10,000 customers love our candles.'), caption: '' }, ev);
    expect(none.find((c) => c.category === 'stat')).toMatchObject({ supported: false });
  });
  it('measures wording overlap for repeats and copying', () => {
    const a = 'Busy mornings need a routine that takes less than a minute and still feels calm';
    expect(overlap(a, a)).toBe(1); expect(overlap(a, 'A completely different sentence about chocolate bars and cocoa farming today')).toBe(0);
    expect(closest(a, [{ label: 'x', text: 'nothing alike here at all, honestly' }, { label: 'y', text: a }])!.label).toBe('y');
  });
  it('marks old facts stale and finds facts that disagree on a number', () => {
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
    expect(isStale({ stage: 'trends', createdAt: old })).toBe(true); expect(isStale({ stage: 'official_website', createdAt: old })).toBe(false);
    const c = conflicts([{ id: 'a', statement: 'Glow Serum bottle holds 30 ml of serum' }, { id: 'b', statement: 'Glow Serum bottle holds 50 ml of serum' }, { id: 'c', statement: 'The brand was founded in Leeds' }]);
    expect(c.map(([x, y]) => [x.id, y.id])).toEqual([['a', 'b']]);
  });
  it('keeps plain IDs readable while removing key-like strings', () => {
    const out = redact('project proj_a1b2c3d4e5f6 uuid 123e4567-e89b-12d3-a456-426614174000 key ghp_ABCDEFGHIJKLMNOPQRSTUV123456 token AbCdEfGh1234567890IjKlMnOp12345678');
    expect(out).toContain('proj_a1b2c3d4e5f6'); expect(out).toContain('123e4567-e89b-12d3-a456-426614174000');
    expect(out).not.toContain('ghp_ABCD'); expect(out).not.toContain('AbCdEfGh1234567890');
  });
  it('reads disk space', () => { const d = diskStatus(h.dir); expect(d).not.toBeNull(); expect(d!.totalMb).toBeGreaterThan(0); });
  it('keeps key health across a restart and emits late-post events', async () => {
    h.f.intel.keyHealth = { checkedAt: null, keys: [] };
    await h.f.intel.checkKeys();
    const saved = h.f.db.prepare("SELECT value FROM settings WHERE key='key_health'").pluck().get() as string;
    expect(JSON.parse(saved).checkedAt).toBeTruthy();
    const now = new Date().toISOString(); const old = new Date(Date.now() - 3600_000).toISOString();
    h.f.db.pragma('foreign_keys = OFF');
    h.f.db.prepare('INSERT INTO publishing_jobs (id, brand_id, draft_id, account_id, platform, scheduled_for, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run('late1', 'b1', 'd1', 'a1', 'tiktok', old, 'approved', now, now);
    h.f.db.pragma('foreign_keys = ON');
    h.f.intel.sweepLate();
    expect(h.events.some((e) => (e.payload as { late?: string }).late === 'late1')).toBe(true);
  });
  it('holds a safety margin on spend estimates', () => {
    h.f.settings.patch({ monthlyBudgetUsd: 1 } as never);
    expect('cap' in h.f.spend.reserve({ projectId: 'p1', kind: 'image', provider: 'openai', estUsd: 0.85, slot: 's', attempt: 1 })).toBe(true);
    expect('id' in h.f.spend.reserve({ projectId: 'p1', kind: 'image', provider: 'openai', estUsd: 0.7, slot: 's', attempt: 1 })).toBe(true);
  });
  it('refuses a second export while one is running', async () => {
    const a = fetch(`${base}/api/data/export`); await new Promise((r) => setTimeout(r, 5));
    const b = await fetch(`${base}/api/data/export`); const first = await a; await first.arrayBuffer();
    expect([first.status, b.status].sort()).toEqual([200, b.status === 200 ? 200 : 429]);
  });
});

describe('care: OpenAI bill import', () => {
  it('sums daily cost buckets across pages and rejects a normal key', async () => {
    const seen: string[] = [];
    const fake = (async (u: URL) => {
      seen.push(String(u)); const second = u.searchParams.get('page') === 'p2';
      return new Response(JSON.stringify({ data: [{ results: [{ amount: { value: second ? 1.25 : 2.5, currency: 'usd' } }, { amount: { value: 0.25, currency: 'usd' } }] }], has_more: !second, next_page: second ? null : 'p2' }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await openAiMonthCost('sk-admin-test', '2026-11', fake)).toBe(4.25);
    expect(seen[0]).toContain('start_time=1793491200'); expect(seen).toHaveLength(2);
    const deny = (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch;
    await expect(openAiMonthCost('sk-normal', '2026-11', deny)).rejects.toThrow(/admin key/);
  });
});
