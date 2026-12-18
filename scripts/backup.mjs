#!/usr/bin/env node
// Consistent online backup of the SQLite database (safe while Ovelle is running).
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

const dataDir = path.resolve((process.env.OVELLE_DATA_DIR ?? process.env.FOUNDRY_DATA_DIR) ?? 'data');
const dbPath = (process.env.OVELLE_DB_PATH ?? process.env.FOUNDRY_DB_PATH) ?? (fs.existsSync(path.join(dataDir, 'ovelle.db')) || !fs.existsSync(path.join(dataDir, 'foundry.db')) ? path.join(dataDir, 'ovelle.db') : path.join(dataDir, 'foundry.db')); // foundry.db: an install from before the rename that has not started since
if (!fs.existsSync(dbPath)) { console.error(`No database at ${dbPath}`); process.exit(1); }
const dir = path.join(dataDir, 'backups'); fs.mkdirSync(dir, { recursive: true });
const out = path.join(dir, `ovelle-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
const db = new Database(dbPath, { readonly: true });
await db.backup(out); db.close();
console.log(`Backup written: ${out}`);
console.log('Also keep a copy of data/master.key (or your OVELLE_MASTER_KEY) — stored API keys cannot be decrypted without it.');
