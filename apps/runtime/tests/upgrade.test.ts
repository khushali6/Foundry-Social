import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../src/db/migrations.js';
import { Ovelle } from '../src/core.js';
import { loadConfig } from '../src/config.js';

describe('upgrading an existing (schema v1) database', () => {
  it('applies the harness migration in place, keeps existing data, and backfills sane defaults', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovelle-upgrade-')); const dbPath = path.join(dir, 'ovelle.db');
    const raw = new Database(dbPath); raw.pragma('foreign_keys = ON');
    raw.exec('CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)'); raw.exec(MIGRATIONS[0].sql);
    raw.prepare('INSERT INTO schema_migrations VALUES (1, ?, ?)').run(MIGRATIONS[0].name, new Date().toISOString());
    const t = new Date().toISOString();
    raw.prepare('INSERT INTO users VALUES (?,?,?)').run('owner', 'Owner', t); raw.prepare('INSERT INTO workspaces VALUES (?,?,?,?)').run('ws_default', 'My Office', 'owner', t);
    raw.prepare("INSERT INTO workflows (id,workspace_id,title,objective,status,created_at,completed_at,summary) VALUES ('wf_old','ws_default','Old mission','An objective from before the upgrade','completed',?,?,'It worked')").run(t, t);
    raw.prepare("INSERT INTO memory_records (id,scope,agent_id,kind,content,importance,created_at,updated_at) VALUES ('mem_old','shared',NULL,'preference','Owner prefers concise reports',0.9,?,?)").run(t, t);
    raw.prepare("INSERT INTO settings (key,value,updated_at) VALUES ('app', ?, ?)").run(JSON.stringify({ maxParallelTasks: 2 }), t);
    raw.close();

    const f = new Ovelle(loadConfig({ dataDir: dir, dbPath, workspaceDir: path.join(dir, 'ws'), masterKey: 'k', enableMockProvider: true }));
    try {
      expect((f.db.prepare('SELECT id FROM schema_migrations ORDER BY id').all() as { id: number }[]).map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
      expect(f.workflows.list().map((w) => [w.id, w.status, w.summary])).toEqual([['wf_old', 'completed', 'It worked']]); // pre-existing workflow is "live" and untouched
      expect(f.memory.get('mem_old')).toMatchObject({ content: 'Owner prefers concise reports', trust: 'trusted' }); // existing memory is trusted, FTS still works
      expect(f.memory.retrieve({ agentId: 'noah', query: 'concise reports', limit: 3 }).map((m) => m.id)).toContain('mem_old');
      expect(f.settings.get().maxParallelTasks).toBe(2); expect(f.settings.get().taskBudgetTokens).toBeNull(); // old settings JSON still loads; new keys default
      expect(f.profiles.list().map((p) => p.id)).toEqual(expect.arrayContaining(['default', 'research'])); expect(f.agents.get('noah')!.config.profileId).toBe('research');
      expect(f.evals.listSuites().length).toBeGreaterThanOrEqual(3);
    } finally { await f.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
