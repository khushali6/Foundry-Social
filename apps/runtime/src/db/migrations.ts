/** Ordered, append-only migrations. Never edit an applied migration — add a new one. */
export const MIGRATIONS: { id: number; name: string; sql: string }[] = [
  {
    id: 1,
    name: 'initial_schema',
    sql: `
CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE agents (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), name TEXT NOT NULL, role TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
  personality TEXT NOT NULL DEFAULT '', instructions TEXT NOT NULL DEFAULT '', appearance TEXT NOT NULL, desk_slot INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1, builtin INTEGER NOT NULL DEFAULT 0, can_plan INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_agents_name ON agents(workspace_id, lower(name));
CREATE TABLE agent_configs (
  agent_id TEXT PRIMARY KEY REFERENCES agents(id) ON DELETE CASCADE, model_config_id TEXT, fallback_model_config_ids TEXT NOT NULL DEFAULT '[]',
  temperature REAL, max_tokens INTEGER, budget_tokens INTEGER, budget_cost_usd REAL, max_retries INTEGER NOT NULL DEFAULT 3,
  step_limit INTEGER NOT NULL DEFAULT 12, allowed_tools TEXT, permission_overrides TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE credentials (id TEXT PRIMARY KEY, ciphertext TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL, hint TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE model_providers (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), kind TEXT NOT NULL, name TEXT NOT NULL, base_url TEXT NOT NULL,
  credential_id TEXT REFERENCES credentials(id) ON DELETE SET NULL, created_at TEXT NOT NULL
);
CREATE TABLE model_configs (
  id TEXT PRIMARY KEY, provider_id TEXT NOT NULL REFERENCES model_providers(id) ON DELETE CASCADE, model TEXT NOT NULL, label TEXT NOT NULL,
  temperature REAL, max_tokens INTEGER, input_price_per_m REAL, output_price_per_m REAL, context_window INTEGER, created_at TEXT NOT NULL
);
CREATE INDEX idx_model_configs_provider ON model_configs(provider_id);

CREATE TABLE tool_definitions (
  name TEXT PRIMARY KEY, description TEXT NOT NULL, category TEXT NOT NULL, input_schema TEXT NOT NULL, output_description TEXT NOT NULL,
  timeout_ms INTEGER NOT NULL, default_level TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE workflows (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), title TEXT NOT NULL, objective TEXT NOT NULL, status TEXT NOT NULL,
  plan TEXT, summary TEXT, error TEXT, budget_tokens INTEGER, created_at TEXT NOT NULL, started_at TEXT, completed_at TEXT, paused INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_workflows_status ON workflows(status);
CREATE TABLE workflow_executions (
  id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, run_number INTEGER NOT NULL, status TEXT NOT NULL,
  started_at TEXT NOT NULL, ended_at TEXT, note TEXT
);
CREATE INDEX idx_wfexec_wf ON workflow_executions(workflow_id);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, key TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
  kind TEXT NOT NULL, agent_id TEXT NOT NULL REFERENCES agents(id), original_agent_id TEXT NOT NULL, status TEXT NOT NULL, attempt INTEGER NOT NULL DEFAULT 0,
  revision_count INTEGER NOT NULL DEFAULT 0, result TEXT, summary TEXT, error TEXT, reviews_task_id TEXT, feedback TEXT, progress REAL NOT NULL DEFAULT 0, tokens_used INTEGER NOT NULL DEFAULT 0,
  priority INTEGER NOT NULL DEFAULT 0, timeout_ms INTEGER, deadline_at TEXT, created_at TEXT NOT NULL, started_at TEXT, ended_at TEXT,
  UNIQUE (workflow_id, key)
);
CREATE INDEX idx_tasks_wf ON tasks(workflow_id, status);
CREATE INDEX idx_tasks_agent ON tasks(agent_id, status);
CREATE TABLE task_dependencies (
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, depends_on_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, depends_on_task_id)
);
CREATE INDEX idx_taskdeps_dep ON task_dependencies(depends_on_task_id);
CREATE TABLE task_checkpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, seq INTEGER NOT NULL, kind TEXT NOT NULL,
  data TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (task_id, seq)
);

CREATE TABLE agent_messages (
  id TEXT PRIMARY KEY, workflow_id TEXT REFERENCES workflows(id) ON DELETE CASCADE, task_id TEXT, from_id TEXT NOT NULL, to_id TEXT NOT NULL, type TEXT NOT NULL,
  content TEXT NOT NULL, context_refs TEXT NOT NULL DEFAULT '[]', in_reply_to TEXT, created_at TEXT NOT NULL, read_at TEXT
);
CREATE INDEX idx_msgs_wf ON agent_messages(workflow_id, created_at);
CREATE INDEX idx_msgs_to ON agent_messages(to_id, created_at);
CREATE INDEX idx_msgs_task ON agent_messages(task_id);

CREATE TABLE memory_records (
  id TEXT PRIMARY KEY, scope TEXT NOT NULL, agent_id TEXT, kind TEXT NOT NULL, content TEXT NOT NULL, source TEXT, source_ref TEXT, importance REAL NOT NULL DEFAULT 0.5,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, expires_at TEXT, last_accessed_at TEXT, access_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_memory_scope ON memory_records(scope, agent_id);
CREATE VIRTUAL TABLE memory_fts USING fts5(content, content='memory_records', content_rowid='rowid', tokenize='porter unicode61');
CREATE TRIGGER memory_ai AFTER INSERT ON memory_records BEGIN INSERT INTO memory_fts(rowid, content) VALUES (new.rowid, new.content); END;
CREATE TRIGGER memory_ad AFTER DELETE ON memory_records BEGIN INSERT INTO memory_fts(memory_fts, rowid, content) VALUES ('delete', old.rowid, old.content); END;
CREATE TRIGGER memory_au AFTER UPDATE OF content ON memory_records BEGIN
  INSERT INTO memory_fts(memory_fts, rowid, content) VALUES ('delete', old.rowid, old.content);
  INSERT INTO memory_fts(rowid, content) VALUES (new.rowid, new.content);
END;

CREATE TABLE approval_requests (
  id TEXT PRIMARY KEY, workflow_id TEXT, task_id TEXT, agent_id TEXT NOT NULL, kind TEXT NOT NULL, dedupe_key TEXT UNIQUE, title TEXT NOT NULL, description TEXT NOT NULL,
  proposed_action TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, resolved_at TEXT
);
CREATE INDEX idx_approvals_status ON approval_requests(status);
CREATE TABLE approval_decisions (
  id TEXT PRIMARY KEY, approval_id TEXT NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE, decision TEXT NOT NULL, comment TEXT, decided_by TEXT NOT NULL, decided_at TEXT NOT NULL
);
CREATE INDEX idx_decisions_approval ON approval_decisions(approval_id);

CREATE TABLE tool_executions (
  id TEXT PRIMARY KEY, task_id TEXT, workflow_id TEXT, agent_id TEXT NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL, status TEXT NOT NULL, level TEXT NOT NULL,
  result TEXT, error TEXT, approval_id TEXT, step INTEGER, started_at TEXT NOT NULL, ended_at TEXT
);
CREATE INDEX idx_toolexec_task ON tool_executions(task_id, step);

CREATE TABLE execution_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, ts TEXT NOT NULL, type TEXT NOT NULL, workflow_id TEXT, task_id TEXT, agent_id TEXT, payload TEXT NOT NULL
);
CREATE INDEX idx_events_wf ON execution_events(workflow_id, seq);
CREATE INDEX idx_events_type ON execution_events(type);

CREATE TABLE recovery_attempts (
  id TEXT PRIMARY KEY, workflow_id TEXT, task_id TEXT, agent_id TEXT, failure_kind TEXT NOT NULL, error TEXT NOT NULL, strategy TEXT NOT NULL, status TEXT NOT NULL,
  detail TEXT, created_at TEXT NOT NULL, finished_at TEXT
);
CREATE INDEX idx_recovery_task ON recovery_attempts(task_id);

CREATE TABLE usage_records (
  id TEXT PRIMARY KEY, ts TEXT NOT NULL, agent_id TEXT, task_id TEXT, workflow_id TEXT, provider_id TEXT, model_config_id TEXT, model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, tokens_reported INTEGER NOT NULL DEFAULT 0, est_cost_usd REAL NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL, error_kind TEXT, rate_limited INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_usage_agent ON usage_records(agent_id);
CREATE INDEX idx_usage_wf ON usage_records(workflow_id);
CREATE INDEX idx_usage_ts ON usage_records(ts);

CREATE TABLE deliverables (
  id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL REFERENCES workflows(id) ON DELETE CASCADE, task_id TEXT, agent_id TEXT NOT NULL, title TEXT NOT NULL,
  kind TEXT NOT NULL, path TEXT, mime TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_deliv_wf ON deliverables(workflow_id);

CREATE TABLE audit_logs (id TEXT PRIMARY KEY, ts TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, target TEXT, detail TEXT NOT NULL DEFAULT '{}');
CREATE INDEX idx_audit_ts ON audit_logs(ts);
`,
  },
  {
    id: 2,
    name: 'harness_layer',
    sql: `
ALTER TABLE agent_configs ADD COLUMN profile_id TEXT;
ALTER TABLE memory_records ADD COLUMN trust TEXT NOT NULL DEFAULT 'trusted';
ALTER TABLE workflows ADD COLUMN kind TEXT NOT NULL DEFAULT 'live';

CREATE TABLE config_versions (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, ref_id TEXT NOT NULL, version INTEGER NOT NULL, content TEXT NOT NULL, note TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
  parent_version_id TEXT, UNIQUE (kind, ref_id, version)
);
CREATE TABLE config_pointers (kind TEXT NOT NULL, ref_id TEXT NOT NULL, active_version_id TEXT NOT NULL REFERENCES config_versions(id), updated_at TEXT NOT NULL, PRIMARY KEY (kind, ref_id));
CREATE TABLE harness_profiles (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', builtin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE skills (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', builtin INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE agent_skills (agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE, skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE, PRIMARY KEY (agent_id, skill_id));

CREATE TABLE harness_sessions (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, workflow_id TEXT NOT NULL, agent_id TEXT NOT NULL, trace_id TEXT NOT NULL, span_id TEXT, mode TEXT NOT NULL DEFAULT 'live',
  profile_version_id TEXT, agent_version_id TEXT, skill_version_ids TEXT NOT NULL DEFAULT '[]', tool_defs_hash TEXT, grant TEXT, base_prompt TEXT, status TEXT NOT NULL,
  started_at TEXT NOT NULL, ended_at TEXT, resumed_count INTEGER NOT NULL DEFAULT 0, meta TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_sessions_task ON harness_sessions(task_id, started_at);

CREATE TABLE trace_spans (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, trace_id TEXT NOT NULL, parent_id TEXT, kind TEXT NOT NULL, name TEXT NOT NULL, workflow_id TEXT, task_id TEXT, session_id TEXT,
  agent_id TEXT, status TEXT NOT NULL DEFAULT 'running', started_at TEXT NOT NULL, ended_at TEXT, duration_ms INTEGER, input TEXT, output TEXT, meta TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX idx_spans_trace ON trace_spans(trace_id, seq);
CREATE INDEX idx_spans_task ON trace_spans(task_id, kind, seq);
CREATE INDEX idx_spans_session ON trace_spans(session_id, seq);
CREATE TABLE context_records (
  id TEXT PRIMARY KEY, span_id TEXT, session_id TEXT NOT NULL, task_id TEXT NOT NULL, step INTEGER NOT NULL, total_tokens INTEGER NOT NULL, budget_tokens INTEGER NOT NULL, sources TEXT NOT NULL,
  compaction TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_ctx_session ON context_records(session_id, step);

CREATE TABLE security_events (id TEXT PRIMARY KEY, ts TEXT NOT NULL, kind TEXT NOT NULL, severity TEXT NOT NULL, agent_id TEXT, task_id TEXT, workflow_id TEXT, detail TEXT NOT NULL DEFAULT '{}');
CREATE INDEX idx_sec_ts ON security_events(ts);

CREATE TABLE eval_suites (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE eval_cases (
  id TEXT PRIMARY KEY, suite_id TEXT NOT NULL REFERENCES eval_suites(id) ON DELETE CASCADE, name TEXT NOT NULL, agent_id TEXT NOT NULL, prompt TEXT NOT NULL, assertions TEXT NOT NULL, fixtures TEXT NOT NULL DEFAULT '{}',
  judge TEXT, generated INTEGER NOT NULL DEFAULT 0, source_ref TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_cases_suite ON eval_cases(suite_id);
CREATE TABLE eval_runs (
  id TEXT PRIMARY KEY, suite_id TEXT NOT NULL REFERENCES eval_suites(id) ON DELETE CASCADE, label TEXT NOT NULL, config TEXT NOT NULL, status TEXT NOT NULL, evaluator_version TEXT NOT NULL, suite_hash TEXT NOT NULL,
  started_at TEXT NOT NULL, ended_at TEXT, totals TEXT, error TEXT
);
CREATE TABLE eval_results (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES eval_runs(id) ON DELETE CASCADE, case_id TEXT NOT NULL, case_name TEXT NOT NULL, passed INTEGER NOT NULL, score REAL NOT NULL, deterministic TEXT NOT NULL, judged TEXT,
  trace_id TEXT, session_id TEXT, tokens INTEGER NOT NULL DEFAULT 0, cost_usd REAL NOT NULL DEFAULT 0, latency_ms INTEGER NOT NULL DEFAULT 0, steps INTEGER NOT NULL DEFAULT 0, output TEXT, error TEXT
);
CREATE INDEX idx_results_run ON eval_results(run_id);

CREATE TABLE improvement_proposals (
  id TEXT PRIMARY KEY, signature TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, target_kind TEXT NOT NULL, target_ref TEXT NOT NULL, base_version_id TEXT NOT NULL, candidate_version_id TEXT, patch TEXT NOT NULL,
  rationale TEXT NOT NULL, evidence TEXT NOT NULL, regression_suite_id TEXT, baseline_run_id TEXT, candidate_run_id TEXT, comparison TEXT, approval_id TEXT, deployed_version_id TEXT, previous_version_id TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, decided_at TEXT, deployed_at TEXT, baseline_stats TEXT
);
CREATE TABLE replay_runs (
  id TEXT PRIMARY KEY, source_session_id TEXT NOT NULL, source_trace_id TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL, new_workflow_id TEXT, new_task_id TEXT, result TEXT, created_at TEXT NOT NULL, ended_at TEXT
);
CREATE TABLE credential_use (id TEXT PRIMARY KEY, ts TEXT NOT NULL, capability TEXT NOT NULL, task_id TEXT, agent_id TEXT, tool TEXT, outcome TEXT NOT NULL, detail TEXT);
`,
  },
  {
    id: 3, name: 'env_secrets',
    sql: `
CREATE TABLE env_values (name TEXT PRIMARY KEY, ciphertext TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL, hint TEXT, secret INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);
`,
  },
  {
    id: 4, name: 'brand_workspaces',
    sql: `
CREATE TABLE brands (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), name TEXT NOT NULL, domain TEXT, description TEXT, industry TEXT, category TEXT,
  geography TEXT, languages TEXT NOT NULL DEFAULT '[]', positioning TEXT, audience TEXT, tone TEXT, brand_values TEXT, restrictions TEXT,
  products TEXT NOT NULL DEFAULT '[]', competitors TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_brands_name ON brands(workspace_id, lower(name));
ALTER TABLE workflows ADD COLUMN brand_id TEXT REFERENCES brands(id) ON DELETE SET NULL;
ALTER TABLE memory_records ADD COLUMN brand_id TEXT REFERENCES brands(id) ON DELETE CASCADE;
CREATE INDEX idx_workflows_brand ON workflows(brand_id);
CREATE INDEX idx_memory_brand ON memory_records(brand_id);
`,
  },
];
