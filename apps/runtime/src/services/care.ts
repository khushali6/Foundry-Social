import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import type { DB } from '../db/database.js';
import { FoundryError } from '../errors.js';
import { newId } from '../util/ids.js';

/**
 * Day-two care: verified backups, key health, late scheduled posts, provider bills and a redacted diagnostics bundle.
 * Nothing here spends money or posts anything; it only reads, checks and reports.
 */

/** Opens a backup read-only and runs SQLite's integrity check. A backup that fails this is not a backup. */
export function verifyBackup(file: string): { ok: boolean; detail: string } {
  let db: Database.Database | null = null;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    const r = db.prepare('PRAGMA integrity_check').pluck().get() as string;
    const n = db.prepare("SELECT count(*) FROM sqlite_master WHERE type='table'").pluck().get() as number;
    return r === 'ok' && n > 0 ? { ok: true, detail: `integrity ok, ${n} tables` } : { ok: false, detail: r === 'ok' ? 'no tables' : r };
  } catch (e) { return { ok: false, detail: (e as Error).message }; } finally { db?.close(); }
}

/** Width and height read from the file header (PNG, JPEG, WebP). Null when the format is unknown or the header is damaged. */
export function imageSize(buf: Buffer): { width: number; height: number } | null {
  try {
    if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (buf.length > 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const t = buf.toString('ascii', 12, 16);
      if (t === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (t === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (t === 'VP8L') { const b = buf.readUInt32LE(21); return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
      return null;
    }
    if (buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1]; const len = buf.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        i += 2 + len;
      }
    }
  } catch { /* fall through */ }
  return null;
}
/** Shortest side under which a product photo is likely to look soft once a provider scales it to a full vertical frame. */
export const MIN_PRODUCT_SIDE = 720;
export function imageSizeOfFile(file: string): { width: number; height: number } | null {
  try { const fd = fs.openSync(file, 'r'); try { const b = Buffer.alloc(256 * 1024); const n = fs.readSync(fd, b, 0, b.length, 0); return imageSize(b.subarray(0, n)); } finally { fs.closeSync(fd); } } catch { return null; }
}

/** Bottom caption margin (in libass's 288-px-high canvas) that keeps text clear of each platform's own buttons and description. */
export function captionMarginV(platform: string | undefined, ugc: boolean, vertical: boolean): number {
  if (!vertical) return ugc ? 30 : 22;
  const p = (platform ?? '').toLowerCase();
  const base = p.includes('tiktok') ? 72 : p.includes('instagram') || p.includes('reel') ? 64 : p.includes('youtube') || p.includes('short') ? 56 : 46;
  return ugc ? Math.max(base, 84) : base;
}

/* ── key health ── */
export interface KeyHealthRow { key: string; status: 'ok' | 'bad' | 'unknown'; detail: string }
export interface KeyHealth { checkedAt: string | null; keys: KeyHealthRow[] }
export async function checkKeys(names: string[], verify: (k: string) => Promise<{ status: 'ok' | 'bad' | 'unknown'; detail: string }>): Promise<KeyHealth> {
  const keys: KeyHealthRow[] = [];
  for (const key of names) { try { const v = await verify(key); keys.push({ key, status: v.status, detail: v.detail }); } catch (e) { keys.push({ key, status: 'unknown', detail: (e as Error).message }); } }
  return { checkedAt: new Date().toISOString(), keys };
}

/* ── late scheduled posts ── */
/** Approved or still-unapproved posts more than `graceMin` past their slot are marked late, once, so the owner hears about it. */
export function sweepLateSchedules(db: DB, graceMin = 15, now = Date.now()): { id: string; brandId: string; status: string }[] {
  const cutoff = new Date(now - graceMin * 60_000).toISOString();
  const rows = db.prepare(`SELECT id, brand_id, status FROM publishing_jobs WHERE status IN ('awaiting_approval','approved') AND scheduled_for IS NOT NULL AND scheduled_for < ? AND (error IS NULL OR error NOT LIKE 'Missed its slot%')`).all(cutoff) as { id: string; brand_id: string; status: string }[];
  const upd = db.prepare('UPDATE publishing_jobs SET error=?, updated_at=? WHERE id=?');
  for (const r of rows) upd.run(r.status === 'awaiting_approval' ? 'Missed its slot: it was never approved. Approve it to post now, or pick a new time.' : 'Missed its slot: it was approved but not sent on time. It will be sent as soon as publishing can run, or pick a new time.', new Date(now).toISOString(), r.id);
  return rows.map((r) => ({ id: r.id, brandId: r.brand_id, status: r.status }));
}

/* ── provider bills ── */
export interface BillRow { month: string; provider: string; estimateUsd: number; actualUsd: number | null; diffUsd: number | null; note: string | null; id: string | null }
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export function addBill(db: DB, b: { month: string; provider: string; actualUsd: number; note?: string | null }) {
  if (!MONTH.test(b.month)) throw new FoundryError('bad_request', 'Month must look like 2026-12');
  const provider = String(b.provider ?? '').trim().toLowerCase().slice(0, 60);
  if (!provider) throw new FoundryError('bad_request', 'Choose a provider');
  const usd = Number(b.actualUsd); if (!Number.isFinite(usd) || usd < 0 || usd > 1e7) throw new FoundryError('bad_request', 'Enter the amount on the bill in US dollars');
  db.prepare('DELETE FROM provider_bills WHERE month=? AND provider=?').run(b.month, provider);
  const id = newId('bill');
  db.prepare('INSERT INTO provider_bills (id, month, provider, actual_usd, note, created_at) VALUES (?,?,?,?,?,?)').run(id, b.month, provider, Math.round(usd * 100) / 100, b.note ? String(b.note).slice(0, 300) : null, new Date().toISOString());
  return { id };
}
export function removeBill(db: DB, id: string) { db.prepare('DELETE FROM provider_bills WHERE id=?').run(id); }
/** Foundry's own estimate per provider per month (model calls + charged media spend) next to the bills the owner typed in. */
export function bills(db: DB, months = 6): BillRow[] {
  const since = new Date(); since.setUTCDate(1); since.setUTCMonth(since.getUTCMonth() - (months - 1)); const from = since.toISOString().slice(0, 7);
  const est = new Map<string, number>(); const k = (m: string, p: string) => `${m}|${p.toLowerCase()}`;
  const add = (m: string, p: string, v: number) => est.set(k(m, p), (est.get(k(m, p)) ?? 0) + v);
  for (const r of db.prepare(`SELECT substr(u.ts,1,7) m, COALESCE(p.kind, u.provider_id, 'unknown') p, SUM(u.est_cost_usd) v FROM usage_records u LEFT JOIN model_providers p ON p.id=u.provider_id WHERE substr(u.ts,1,7) >= ? GROUP BY 1,2`).all(from) as { m: string; p: string; v: number }[]) add(r.m, r.p, r.v);
  for (const r of db.prepare(`SELECT substr(ts,1,7) m, provider p, SUM(est_usd) v FROM spend_ledger WHERE status='charged' AND substr(ts,1,7) >= ? GROUP BY 1,2`).all(from) as { m: string; p: string; v: number }[]) add(r.m, r.p, r.v);
  const out = new Map<string, BillRow>();
  for (const [key, v] of est) { const [month, provider] = key.split('|'); out.set(key, { month, provider, estimateUsd: round(v), actualUsd: null, diffUsd: null, note: null, id: null }); }
  for (const b of db.prepare('SELECT id, month, provider, actual_usd, note FROM provider_bills WHERE month >= ?').all(from) as { id: string; month: string; provider: string; actual_usd: number; note: string | null }[]) {
    const row = out.get(k(b.month, b.provider)) ?? { month: b.month, provider: b.provider, estimateUsd: 0, actualUsd: null, diffUsd: null, note: null, id: null };
    row.actualUsd = b.actual_usd; row.diffUsd = round(b.actual_usd - row.estimateUsd); row.note = b.note; row.id = b.id; out.set(k(b.month, b.provider), row);
  }
  return [...out.values()].sort((a, b) => b.month.localeCompare(a.month) || a.provider.localeCompare(b.provider));
}
const round = (n: number) => Math.round(n * 10000) / 10000;

/* ── diagnostics ── */
const SECRETISH = /(sk-[A-Za-z0-9_-]{8,}|pk_(live|test)_[A-Za-z0-9]+|AIza[0-9A-Za-z_-]{20,}|Bearer\s+[A-Za-z0-9._-]+|[A-Za-z0-9_-]{32,})/g;
/** Removes anything that looks like a key or token, plus email addresses, from free text. */
export function redact(s: unknown): string { return String(s ?? '').replace(SECRETISH, '[redacted]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]').slice(0, 400); }

export function recentFailures(db: DB) {
  const q = <T>(sql: string): T[] => { try { return db.prepare(sql).all() as T[]; } catch { return []; } };
  return {
    jobs: q<{ kind: string; status: string; error: string; updated_at: string }>(`SELECT kind, status, error, updated_at FROM jobs WHERE status IN ('failed','dead') ORDER BY updated_at DESC LIMIT 20`).map((r) => ({ ...r, error: redact(r.error) })),
    publishing: q<{ status: string; error: string; scheduled_for: string; updated_at: string }>(`SELECT status, error, scheduled_for, updated_at FROM publishing_jobs WHERE status IN ('failed','unknown','partial') OR error LIKE 'Missed its slot%' ORDER BY updated_at DESC LIMIT 20`).map((r) => ({ ...r, error: redact(r.error) })),
    projects: q<{ status: string; error: string; updated_at: string }>(`SELECT status, error, updated_at FROM creative_projects WHERE status IN ('failed','blocked') ORDER BY updated_at DESC LIMIT 20`).map((r) => ({ ...r, error: redact(r.error) })),
    accounts: q<{ platform: string; status: string; sync_error: string }>(`SELECT platform, status, sync_error FROM social_accounts WHERE status='needs_reconnect'`).map((r) => ({ ...r, sync_error: redact(r.sync_error) })),
  };
}

/** Files that make up a user's export: a fresh verified database copy plus uploaded and produced media. Never the master key. */
export function exportEntries(dataDir: string, backupFile: string): string[] {
  const out = [path.relative(dataDir, backupFile)];
  for (const n of fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []) {
    if (n === 'backups' || n === 'master.key' || n.endsWith('.db') || n.includes('.db-') || n.startsWith('.') || n === 'users') continue;
    out.push(n);
  }
  return out;
}
