#!/usr/bin/env node
// Multi-user backup: consistent online copies of every user's database plus their files, packed into one
// dated archive. Safe while Ovelle is running. Keeps the newest OVELLE_BACKUP_KEEP archives (default 14).
// Usage: OVELLE_DATA_DIR=/srv/ovelle/data node scripts/backup-all.mjs [/where/to/put/archives]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import Database from 'better-sqlite3';

const dataDir = path.resolve((process.env.OVELLE_DATA_DIR ?? process.env.FOUNDRY_DATA_DIR) ?? 'data');
const outDir = path.resolve(process.argv[2] ?? path.join(dataDir, '..', 'backups'));
const keep = Math.max(1, Number((process.env.OVELLE_BACKUP_KEEP ?? process.env.FOUNDRY_BACKUP_KEEP)) || 14);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-backup-'));
const snap = path.join(work, `ovelle-${stamp}`);
fs.mkdirSync(outDir, { recursive: true });

async function copyDb(src, dest) { fs.mkdirSync(path.dirname(dest), { recursive: true }); const db = new Database(src, { readonly: true }); try { await db.backup(dest); } finally { db.close(); } }
// Spaces made before the rename to Ovelle may still hold foundry.db until they next open; back up whichever exists.
const dbIn = (d) => ['ovelle.db', 'foundry.db'].map((n) => path.join(d, n)).find((f) => fs.existsSync(f));
function copyTree(src, dest) { if (fs.existsSync(src)) fs.cpSync(src, dest, { recursive: true }); }

let users = 0;
const usersDir = path.join(dataDir, 'users');
for (const id of fs.existsSync(usersDir) ? fs.readdirSync(usersDir) : []) {
  const dir = path.join(usersDir, id);
  const db = dbIn(dir); if (!db) continue;
  await copyDb(db, path.join(snap, 'users', id, 'ovelle.db'));
  for (const entry of fs.readdirSync(dir)) {
    if (/^(ovelle|foundry)\.db(-wal|-shm)?$/.test(entry)) continue; // the consistent copy above replaces these
    copyTree(path.join(dir, entry), path.join(snap, 'users', id, entry));
  }
  users++;
}
{ const db = dbIn(dataDir); if (db) await copyDb(db, path.join(snap, 'ovelle.db')); }
if (fs.existsSync(path.join(dataDir, 'master.key'))) fs.copyFileSync(path.join(dataDir, 'master.key'), path.join(snap, 'master.key'));

const archive = path.join(outDir, `ovelle-${stamp}.tar.gz`);
execFileSync('tar', ['-czf', archive, '-C', work, path.basename(snap)]);
fs.chmodSync(archive, 0o600);
fs.rmSync(work, { recursive: true, force: true });
const old = fs.readdirSync(outDir).filter((f) => /^(ovelle|foundry)-.*\.tar\.gz$/.test(f)).sort().reverse().slice(keep);
for (const f of old) fs.rmSync(path.join(outDir, f));
console.log(`Backed up ${users} user workspace(s) to ${archive} (${(fs.statSync(archive).size / 1e6).toFixed(1)} MB). Kept the newest ${keep}.`);
