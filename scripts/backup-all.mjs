#!/usr/bin/env node
// Multi-user backup: consistent online copies of every user's database plus their files, packed into one
// dated archive. Safe while Foundry is running. Keeps the newest FOUNDRY_BACKUP_KEEP archives (default 14).
// Usage: FOUNDRY_DATA_DIR=/srv/foundry/data node scripts/backup-all.mjs [/where/to/put/archives]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import Database from 'better-sqlite3';

const dataDir = path.resolve(process.env.FOUNDRY_DATA_DIR ?? 'data');
const outDir = path.resolve(process.argv[2] ?? path.join(dataDir, '..', 'backups'));
const keep = Math.max(1, Number(process.env.FOUNDRY_BACKUP_KEEP) || 14);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'foundry-backup-'));
const snap = path.join(work, `foundry-${stamp}`);
fs.mkdirSync(outDir, { recursive: true });

async function copyDb(src, dest) { fs.mkdirSync(path.dirname(dest), { recursive: true }); const db = new Database(src, { readonly: true }); try { await db.backup(dest); } finally { db.close(); } }
function copyTree(src, dest) { if (fs.existsSync(src)) fs.cpSync(src, dest, { recursive: true }); }

let users = 0;
const usersDir = path.join(dataDir, 'users');
for (const id of fs.existsSync(usersDir) ? fs.readdirSync(usersDir) : []) {
  const dir = path.join(usersDir, id);
  if (!fs.existsSync(path.join(dir, 'foundry.db'))) continue;
  await copyDb(path.join(dir, 'foundry.db'), path.join(snap, 'users', id, 'foundry.db'));
  for (const entry of fs.readdirSync(dir)) {
    if (/^foundry\.db(-wal|-shm)?$/.test(entry)) continue; // the consistent copy above replaces these
    copyTree(path.join(dir, entry), path.join(snap, 'users', id, entry));
  }
  users++;
}
if (fs.existsSync(path.join(dataDir, 'foundry.db'))) await copyDb(path.join(dataDir, 'foundry.db'), path.join(snap, 'foundry.db'));
if (fs.existsSync(path.join(dataDir, 'master.key'))) fs.copyFileSync(path.join(dataDir, 'master.key'), path.join(snap, 'master.key'));

const archive = path.join(outDir, `foundry-${stamp}.tar.gz`);
execFileSync('tar', ['-czf', archive, '-C', work, path.basename(snap)]);
fs.chmodSync(archive, 0o600);
fs.rmSync(work, { recursive: true, force: true });
const old = fs.readdirSync(outDir).filter((f) => /^foundry-.*\.tar\.gz$/.test(f)).sort().reverse().slice(keep);
for (const f of old) fs.rmSync(path.join(outDir, f));
console.log(`Backed up ${users} user workspace(s) to ${archive} (${(fs.statSync(archive).size / 1e6).toFixed(1)} MB). Kept the newest ${keep}.`);
