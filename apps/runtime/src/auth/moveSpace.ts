import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { loadConfig } from '../config.js';
import { adoptLegacyDb } from '../legacyNames.js';

const ID = /^[A-Za-z0-9_-]{3,80}$/;

/** True when a space has anything a person made in it (a brand, a project, a saved key or an uploaded file). */
export function spaceHasData(dir: string): boolean {
  const dbPath = path.join(dir, 'ovelle.db'); adoptLegacyDb(dbPath);
  if (!fs.existsSync(dbPath)) return false;
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    for (const t of ['brands', 'creative_projects', 'env_values', 'media_assets']) {
      try { if (db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get()) return true; } catch { /* table missing in an old space */ }
    }
    return false;
  } finally { db.close(); }
}

/**
 * Operator tool for duplicate sign-ins: when one person ended up with two Clerk user ids (for example email first,
 * then Google before account linking was on), move their space to the id they now use. Run it with the server
 * stopped. It refuses to overwrite a space that already holds anything, so it can never merge two people's data.
 */
export function moveSpace(dataDir: string, from: string, to: string): { moved: true; replacedEmpty: boolean } {
  if (!ID.test(from) || !ID.test(to) || from === to) throw new Error('Give two different, valid user ids.');
  const root = path.join(dataDir, 'users');
  const src = path.join(root, from); const dst = path.join(root, to);
  adoptLegacyDb(path.join(src, 'ovelle.db'));
  if (!fs.existsSync(path.join(src, 'ovelle.db'))) throw new Error(`No space found for ${from}.`);
  let replacedEmpty = false;
  if (fs.existsSync(dst)) {
    if (spaceHasData(dst)) throw new Error(`${to} already has its own data. Nothing was moved; merge by hand if both belong to the same person.`);
    const aside = path.join(root, `.trash-${to}-${Date.now()}`);
    fs.renameSync(dst, aside); fs.rmSync(aside, { recursive: true, force: true }); replacedEmpty = true;
  }
  fs.renameSync(src, dst);
  return { moved: true, replacedEmpty };
}

if (process.argv[1] && /moveSpace\.(ts|js)$/.test(process.argv[1])) {
  const [from, to] = process.argv.slice(2);
  const dataDir = loadConfig().dataDir;
  try { console.log(JSON.stringify(moveSpace(dataDir, from ?? '', to ?? ''))); }
  catch (e) { console.error((e as Error).message); process.exit(1); }
}
