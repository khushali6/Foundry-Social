import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { adoptLegacyEnv, adoptLegacyDb, adoptLegacySpaces } from '../src/legacyNames.js';
import { openDatabase } from '../src/db/database.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-legacy-'));

describe('installs made before the rename to Ovelle', () => {
  it('reads FOUNDRY_* settings as OVELLE_*, without overriding a new value', () => {
    const env: NodeJS.ProcessEnv = { FOUNDRY_PORT: '5000', FOUNDRY_MULTI_USER: '1', OVELLE_MULTI_USER: '0', OTHER: 'x' };
    adoptLegacyEnv(env);
    expect(env.OVELLE_PORT).toBe('5000');
    expect(env.OVELLE_MULTI_USER).toBe('0');
    expect(env.OTHER).toBe('x');
  });

  it('opens an old foundry.db as ovelle.db with its data, including writes still in the WAL file', () => {
    const dir = tmp(); const old = path.join(dir, 'foundry.db');
    const a = openDatabase(old);
    a.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('legacy_marker', '\"kept\"', 'now')").run();
    // Copy the files while the WAL still holds the write, as after a crash or kill.
    const snap = tmp();
    for (const f of fs.readdirSync(dir)) fs.copyFileSync(path.join(dir, f), path.join(snap, f));
    a.close();
    expect(fs.existsSync(path.join(snap, 'foundry.db-wal'))).toBe(true);
    const db = openDatabase(path.join(snap, 'ovelle.db'));
    expect((db.prepare("SELECT value FROM settings WHERE key='legacy_marker'").get() as { value: string }).value).toBe('"kept"');
    db.close();
    expect(fs.existsSync(path.join(snap, 'foundry.db'))).toBe(false);
    expect(fs.existsSync(path.join(snap, 'foundry.db-wal'))).toBe(false);
  });

  it('never replaces an existing ovelle.db, and renames every hosted space', () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'ovelle.db'), 'new'); fs.writeFileSync(path.join(dir, 'foundry.db'), 'old');
    adoptLegacyDb(path.join(dir, 'ovelle.db'));
    expect(fs.readFileSync(path.join(dir, 'ovelle.db'), 'utf8')).toBe('new');
    const users = tmp();
    for (const u of ['user_aa', 'user_bb']) { fs.mkdirSync(path.join(users, u)); new Database(path.join(users, u, 'foundry.db')).close(); }
    adoptLegacySpaces(users);
    for (const u of ['user_aa', 'user_bb']) { expect(fs.existsSync(path.join(users, u, 'ovelle.db'))).toBe(true); expect(fs.existsSync(path.join(users, u, 'foundry.db'))).toBe(false); }
  });
});
