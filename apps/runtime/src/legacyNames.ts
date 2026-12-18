import fs from 'node:fs';
import path from 'node:path';

/**
 * Ovelle was called Foundry before. Installs made under the old name keep working:
 * - every FOUNDRY_* environment variable is read as OVELLE_* when the new name is not set;
 * - a database file named foundry.db (with its -wal/-shm files) is renamed to ovelle.db before it is first opened.
 */
export const LEGACY_DB = 'foundry.db';
export const DB_FILE = 'ovelle.db';

export function adoptLegacyEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith('FOUNDRY_') || v === undefined) continue;
    const n = `OVELLE_${k.slice('FOUNDRY_'.length)}`;
    if (env[n] === undefined) env[n] = v;
  }
  return env;
}

/** If dbPath is an ovelle.db that does not exist yet and a foundry.db sits next to it, rename the old files into place. */
export function adoptLegacyDb(dbPath: string): void {
  if (dbPath === ':memory:' || path.basename(dbPath) !== DB_FILE || fs.existsSync(dbPath)) return;
  const old = path.join(path.dirname(dbPath), LEGACY_DB);
  if (!fs.existsSync(old)) return;
  // The -wal file holds committed writes not yet in the main file, so it moves together with it (never left behind).
  for (const suffix of ['-wal', '-shm']) if (fs.existsSync(old + suffix) && !fs.existsSync(dbPath + suffix)) fs.renameSync(old + suffix, dbPath + suffix);
  fs.renameSync(old, dbPath);
}

/** Rename foundry.db to ovelle.db in every per-user space under a multi-user data folder (run once at start, before any space opens). */
export function adoptLegacySpaces(usersDir: string): void {
  let names: string[] = [];
  try { names = fs.readdirSync(usersDir); } catch { return; }
  for (const d of names) { try { adoptLegacyDb(path.join(usersDir, d, DB_FILE)); } catch (e) { console.error(`[ovelle] could not rename the old database in ${d}: ${(e as Error).message}`); } }
}

adoptLegacyEnv();
