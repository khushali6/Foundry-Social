#!/usr/bin/env node
// Restore a backup:  npm run restore -- data/backups/ovelle-XXXX.db     (stop Ovelle first)
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const src = process.argv[2];
if (!src || !fs.existsSync(src)) { console.error('Usage: npm run restore -- <backup-file.db>'); process.exit(1); }
const dataDir = path.resolve((process.env.OVELLE_DATA_DIR ?? process.env.FOUNDRY_DATA_DIR) ?? 'data');
const dbPath = (process.env.OVELLE_DB_PATH ?? process.env.FOUNDRY_DB_PATH) ?? path.join(dataDir, 'ovelle.db');
const port = (process.env.OVELLE_PORT ?? process.env.FOUNDRY_PORT) ?? 4777;
try { const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) }); if (r.ok) { console.error(`Ovelle is still running on :${port}. Stop it before restoring.`); process.exit(1); } } catch { /* not running — good */ }
const check = new Database(src, { readonly: true });
const ok = check.pragma('integrity_check', { simple: true }); check.close();
if (ok !== 'ok') { console.error(`Backup failed integrity check: ${ok}`); process.exit(1); }
if (fs.existsSync(dbPath)) { const keep = `${dbPath}.before-restore-${Date.now()}`; fs.copyFileSync(dbPath, keep); console.log(`Current database saved to ${keep}`); }
for (const ext of ['-wal', '-shm']) fs.rmSync(dbPath + ext, { force: true });
fs.mkdirSync(path.dirname(dbPath), { recursive: true }); fs.copyFileSync(src, dbPath);
console.log(`Restored ${src} → ${dbPath}. Start Ovelle again with: npm start`);
