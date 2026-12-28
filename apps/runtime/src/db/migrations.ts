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
  {
    id: 5, name: 'brand_intelligence',
    sql: `
CREATE TABLE jobs (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, brand_id TEXT REFERENCES brands(id) ON DELETE CASCADE, payload TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL DEFAULT 3, timeout_ms INTEGER NOT NULL DEFAULT 900000, idempotency_key TEXT UNIQUE,
  run_after TEXT NOT NULL, lease_owner TEXT, lease_until TEXT, heartbeat_at TEXT, checkpoint TEXT, result TEXT, error TEXT, cancel_requested INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, started_at TEXT, ended_at TEXT
);
CREATE INDEX idx_jobs_ready ON jobs(status, run_after);
CREATE TABLE usage_counters (resource TEXT NOT NULL, period TEXT NOT NULL, brand_id TEXT NOT NULL DEFAULT '', amount REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY (resource, period, brand_id));

CREATE TABLE research_runs (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, workflow_id TEXT, job_id TEXT, status TEXT NOT NULL, objective TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '{}', coverage TEXT, summary TEXT, error TEXT, created_at TEXT NOT NULL, started_at TEXT, ended_at TEXT
);
CREATE INDEX idx_runs_brand ON research_runs(brand_id, created_at);
CREATE TABLE research_stages (
  id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES research_runs(id) ON DELETE CASCADE, key TEXT NOT NULL, idx INTEGER NOT NULL, title TEXT NOT NULL, agent_id TEXT NOT NULL,
  status TEXT NOT NULL, reason TEXT, detail TEXT NOT NULL DEFAULT '{}', started_at TEXT, ended_at TEXT, UNIQUE(run_id, key)
);
CREATE TABLE sources (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, run_id TEXT, url TEXT NOT NULL, title TEXT, kind TEXT NOT NULL, fetched_via TEXT NOT NULL,
  status TEXT NOT NULL, http_status INTEGER, content_hash TEXT, text TEXT, chars INTEGER NOT NULL DEFAULT 0, error TEXT, fetched_at TEXT NOT NULL, UNIQUE(brand_id, url)
);
CREATE TABLE facts (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, run_id TEXT, stage TEXT, subject TEXT NOT NULL, predicate TEXT NOT NULL, object TEXT NOT NULL,
  statement TEXT NOT NULL, claim_type TEXT NOT NULL, confidence REAL NOT NULL, status TEXT NOT NULL, method TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_facts_brand ON facts(brand_id, status);
CREATE TABLE evidence (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, fact_id TEXT NOT NULL REFERENCES facts(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE, excerpt TEXT NOT NULL, location INTEGER, grounded INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX idx_evidence_fact ON evidence(fact_id);
CREATE VIRTUAL TABLE facts_fts USING fts5(fact_id UNINDEXED, brand_id UNINDEXED, statement);
CREATE TABLE competitors (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, name TEXT NOT NULL, domain TEXT, status TEXT NOT NULL, source TEXT NOT NULL,
  rationale TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_competitors_name ON competitors(brand_id, lower(name));
CREATE TABLE social_accounts (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, platform TEXT NOT NULL, handle TEXT NOT NULL, url TEXT, source TEXT NOT NULL,
  zernio_account_id TEXT, authorized INTEGER NOT NULL DEFAULT 0, display_name TEXT, followers INTEGER, status TEXT NOT NULL, last_synced_at TEXT, sync_error TEXT, created_at TEXT NOT NULL,
  UNIQUE(brand_id, platform, handle)
);
CREATE TABLE content_items (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, account_id TEXT REFERENCES social_accounts(id) ON DELETE SET NULL, platform TEXT NOT NULL,
  external_id TEXT NOT NULL, url TEXT, kind TEXT NOT NULL, caption TEXT, published_at TEXT, metrics TEXT NOT NULL DEFAULT '{}', normalized TEXT NOT NULL DEFAULT '{}', thumbnail TEXT,
  media_asset_id TEXT, source TEXT NOT NULL, campaign_id TEXT, draft_id TEXT, ingested_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(brand_id, platform, external_id)
);
CREATE INDEX idx_content_brand ON content_items(brand_id, published_at);
CREATE TABLE media_assets (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, content_item_id TEXT, filename TEXT NOT NULL, path TEXT NOT NULL, mime TEXT NOT NULL,
  bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, origin TEXT NOT NULL, consent_cloud INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE video_analyses (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, media_asset_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE, status TEXT NOT NULL,
  metadata TEXT, scenes TEXT, keyframes TEXT, audio TEXT, transcript TEXT, transcript_status TEXT, transcript_reason TEXT, observations TEXT, error TEXT, created_at TEXT NOT NULL, ended_at TEXT
);
CREATE TABLE comment_records (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, content_item_id TEXT REFERENCES content_items(id) ON DELETE CASCADE, external_id TEXT,
  author_hash TEXT, text_redacted TEXT NOT NULL, lang TEXT, sentiment REAL NOT NULL DEFAULT 0, is_question INTEGER NOT NULL DEFAULT 0, is_objection INTEGER NOT NULL DEFAULT 0,
  themes TEXT NOT NULL DEFAULT '[]', like_count INTEGER NOT NULL DEFAULT 0, created_time TEXT, text_hash TEXT NOT NULL, ingested_at TEXT NOT NULL, UNIQUE(brand_id, content_item_id, text_hash)
);
CREATE TABLE comment_themes (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, theme TEXT NOT NULL, terms TEXT NOT NULL, count INTEGER NOT NULL, sentiment REAL NOT NULL,
  questions INTEGER NOT NULL, objections INTEGER NOT NULL, examples TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(brand_id, theme)
);
CREATE TABLE audience_insights (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, run_id TEXT, kind TEXT NOT NULL, statement TEXT NOT NULL, claim_type TEXT NOT NULL,
  confidence REAL NOT NULL, sample_size INTEGER NOT NULL DEFAULT 0, evidence TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
);
CREATE TABLE kg_nodes (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, type TEXT NOT NULL, label TEXT NOT NULL, norm TEXT NOT NULL, props TEXT NOT NULL DEFAULT '{}',
  confidence REAL NOT NULL DEFAULT 0.5, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(brand_id, type, norm)
);
CREATE TABLE kg_edges (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, src TEXT NOT NULL REFERENCES kg_nodes(id) ON DELETE CASCADE, dst TEXT NOT NULL REFERENCES kg_nodes(id) ON DELETE CASCADE,
  relation TEXT NOT NULL, confidence REAL NOT NULL, method TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', evidence TEXT NOT NULL DEFAULT '[]', note TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(brand_id, src, dst, relation)
);
CREATE TABLE kg_history (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, entity_kind TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL, before TEXT, after TEXT, actor TEXT NOT NULL, reason TEXT, ts TEXT NOT NULL);
CREATE INDEX idx_kg_history ON kg_history(entity_id);
CREATE VIRTUAL TABLE kg_fts USING fts5(node_id UNINDEXED, brand_id UNINDEXED, label, type);
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, name TEXT NOT NULL, objective TEXT NOT NULL, brief TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL,
  weights TEXT NOT NULL, workflow_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE campaign_concepts (
  id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, title TEXT NOT NULL, idea TEXT NOT NULL,
  hook TEXT, format TEXT NOT NULL, platforms TEXT NOT NULL, rationale TEXT, evidence TEXT NOT NULL DEFAULT '[]', score TEXT NOT NULL, risks TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL,
  author TEXT NOT NULL, method TEXT NOT NULL, decided_at TEXT, created_at TEXT NOT NULL
);
CREATE TABLE content_drafts (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, campaign_id TEXT REFERENCES campaigns(id) ON DELETE CASCADE, concept_id TEXT, platform TEXT NOT NULL,
  format TEXT NOT NULL, caption TEXT NOT NULL, script TEXT, shot_list TEXT NOT NULL DEFAULT '[]', hashtags TEXT NOT NULL DEFAULT '[]', alt_text TEXT, media_url TEXT, variant_of TEXT, author TEXT NOT NULL,
  method TEXT NOT NULL, status TEXT NOT NULL, qa TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE publishing_jobs (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, draft_id TEXT NOT NULL REFERENCES content_drafts(id) ON DELETE CASCADE, account_id TEXT NOT NULL,
  platform TEXT NOT NULL, scheduled_for TEXT NOT NULL, status TEXT NOT NULL, approval_id TEXT, job_id TEXT, zernio_post_id TEXT, platform_post_url TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE performance_snapshots (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, content_item_id TEXT NOT NULL REFERENCES content_items(id) ON DELETE CASCADE, captured_at TEXT NOT NULL,
  metrics TEXT NOT NULL, normalized TEXT NOT NULL, source TEXT NOT NULL
);
CREATE INDEX idx_perf_item ON performance_snapshots(content_item_id, captured_at);
CREATE TABLE learnings (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, statement TEXT NOT NULL, claim_type TEXT NOT NULL, sample_size INTEGER NOT NULL, evidence TEXT NOT NULL,
  proposed_guideline TEXT, status TEXT NOT NULL, approval_id TEXT, created_at TEXT NOT NULL, decided_at TEXT
);
CREATE TABLE brand_guidelines (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, text TEXT NOT NULL, origin TEXT NOT NULL, learning_id TEXT, status TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE reports (id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, kind TEXT NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL);
`,
  },
  {
    id: 6, name: 'media_segments_and_draft_history',
    sql: `
ALTER TABLE video_analyses ADD COLUMN segments TEXT;
CREATE TABLE draft_revisions (
  id TEXT PRIMARY KEY, draft_id TEXT NOT NULL REFERENCES content_drafts(id) ON DELETE CASCADE, brand_id TEXT NOT NULL, caption TEXT NOT NULL, script TEXT, hashtags TEXT NOT NULL DEFAULT '[]',
  alt_text TEXT, media_url TEXT, author TEXT NOT NULL, note TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_rev_draft ON draft_revisions(draft_id, created_at);
`,
  },
  {
    id: 7, name: 'gateway_observability_graph_provenance',
    sql: `
ALTER TABLE usage_records ADD COLUMN request_id TEXT;
ALTER TABLE usage_records ADD COLUMN purpose TEXT;
ALTER TABLE usage_records ADD COLUMN attempt INTEGER;
CREATE INDEX idx_usage_request ON usage_records(request_id);
`,
  },
  {
    id: 8, name: 'graph_provenance',
    sql: `
ALTER TABLE kg_edges ADD COLUMN kind TEXT NOT NULL DEFAULT 'fact';
ALTER TABLE kg_edges ADD COLUMN run_id TEXT;
ALTER TABLE kg_edges ADD COLUMN stage TEXT;
ALTER TABLE kg_edges ADD COLUMN first_seen TEXT;
ALTER TABLE kg_edges ADD COLUMN last_seen TEXT;
UPDATE kg_edges SET first_seen=created_at, last_seen=updated_at;
UPDATE kg_edges SET kind='stated' WHERE method IN ('user_profile','user');
UPDATE kg_edges SET kind='structural' WHERE method='structural';
UPDATE kg_edges SET kind='hypothesis' WHERE method IN ('opportunity_analysis','web_search_interpretation');
ALTER TABLE kg_nodes ADD COLUMN aliases TEXT NOT NULL DEFAULT '[]';
ALTER TABLE kg_nodes ADD COLUMN last_seen TEXT;
UPDATE kg_nodes SET last_seen=updated_at;
CREATE TABLE kg_edge_evidence (edge_id TEXT NOT NULL REFERENCES kg_edges(id) ON DELETE CASCADE, fact_id TEXT NOT NULL, brand_id TEXT NOT NULL, PRIMARY KEY (edge_id, fact_id));
CREATE INDEX idx_kgee_fact ON kg_edge_evidence(fact_id);
INSERT OR IGNORE INTO kg_edge_evidence (edge_id, fact_id, brand_id) SELECT e.id, j.value, e.brand_id FROM kg_edges e, json_each(e.evidence) j;
-- Remove the synthetic "<brand> audience" nodes that earlier versions created without any evidence.
DELETE FROM kg_nodes WHERE type='audience' AND id IN (SELECT dst FROM kg_edges WHERE relation='serves' AND method='structural') AND id NOT IN (SELECT dst FROM kg_edges WHERE method!='structural') AND id NOT IN (SELECT src FROM kg_edges);
DELETE FROM kg_fts WHERE node_id NOT IN (SELECT id FROM kg_nodes);
CREATE INDEX idx_kge_stage ON kg_edges(brand_id, stage, status);
`,
  },
  {
    id: 9, name: 'creative_studio',
    sql: `
CREATE TABLE creative_projects (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, title TEXT NOT NULL, request TEXT NOT NULL, status TEXT NOT NULL, stage TEXT, error TEXT,
  workflow_id TEXT, job_id TEXT, approval_id TEXT, selected_concept_id TEXT, current_script_id TEXT, iterations TEXT NOT NULL DEFAULT '[]', report TEXT, idempotency_key TEXT UNIQUE,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT
);
CREATE INDEX idx_cp_brand ON creative_projects(brand_id, created_at);
CREATE TABLE creative_concepts (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES creative_projects(id) ON DELETE CASCADE, brand_id TEXT NOT NULL, title TEXT NOT NULL, angle TEXT NOT NULL, hook TEXT NOT NULL,
  archetype TEXT NOT NULL, tone TEXT NOT NULL, visual TEXT NOT NULL, evidence TEXT NOT NULL DEFAULT '[]', score TEXT NOT NULL, novelty TEXT NOT NULL, fingerprint TEXT NOT NULL,
  status TEXT NOT NULL, reject_reason TEXT, created_at TEXT NOT NULL
);
CREATE INDEX idx_cc_brand ON creative_concepts(brand_id, created_at);
CREATE TABLE creative_scripts (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES creative_projects(id) ON DELETE CASCADE, concept_id TEXT NOT NULL, iteration INTEGER NOT NULL, duration_sec INTEGER,
  beats TEXT NOT NULL, caption TEXT NOT NULL, hashtags TEXT NOT NULL DEFAULT '[]', cta TEXT NOT NULL DEFAULT '', image_prompt TEXT NOT NULL DEFAULT '', word_count INTEGER NOT NULL, est_speech_sec REAL NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(project_id, iteration)
);
CREATE TABLE creative_assets (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES creative_projects(id) ON DELETE CASCADE, brand_id TEXT NOT NULL, kind TEXT NOT NULL, slot TEXT NOT NULL, status TEXT NOT NULL,
  provider TEXT, model TEXT, prompt TEXT, path TEXT, mime TEXT, width INTEGER, height INTEGER, duration_sec REAL, bytes INTEGER, error TEXT, qa TEXT, meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(project_id, slot)
);
`,
  },
  {
    id: 10, name: 'creative_evidence_pack',
    sql: `ALTER TABLE creative_projects ADD COLUMN evidence_pack TEXT;`,
  },
  {
    id: 11, name: 'creative_brain',
    sql: `
-- Owner feedback on studio work (rejections, change requests, concept switches, edits): the studio's memory of what this brand wants.
CREATE TABLE creative_feedback (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, project_id TEXT, concept_id TEXT, kind TEXT NOT NULL, area TEXT NOT NULL,
  note TEXT NOT NULL, context TEXT NOT NULL DEFAULT '{}', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE INDEX idx_cfb_brand ON creative_feedback(brand_id, created_at);
-- Creative references the owner collects: cited for structure, never copied.
CREATE TABLE creative_references (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, title TEXT NOT NULL, url TEXT, note TEXT NOT NULL, why TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]', fingerprint TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
);
ALTER TABLE creative_concepts ADD COLUMN stage TEXT NOT NULL DEFAULT 'developed';
ALTER TABLE creative_concepts ADD COLUMN judge TEXT;
ALTER TABLE creative_concepts ADD COLUMN hooks TEXT NOT NULL DEFAULT '[]';
ALTER TABLE creative_projects ADD COLUMN budget_usd REAL;
ALTER TABLE creative_projects ADD COLUMN plan_item_id TEXT;
ALTER TABLE creative_projects ADD COLUMN claims TEXT;
ALTER TABLE creative_projects ADD COLUMN policy TEXT;
ALTER TABLE creative_scripts ADD COLUMN origin TEXT NOT NULL DEFAULT 'critique';
ALTER TABLE creative_assets ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE creative_assets ADD COLUMN vision TEXT;
ALTER TABLE content_drafts ADD COLUMN studio_project_id TEXT;
ALTER TABLE media_assets ADD COLUMN rights_confirmed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE media_assets ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
-- Paid work that is not a text-model call (media generation), for project and monthly spend caps.
CREATE TABLE spend_ledger (
  id TEXT PRIMARY KEY, ts TEXT NOT NULL, brand_id TEXT, project_id TEXT, workflow_id TEXT, kind TEXT NOT NULL, provider TEXT NOT NULL, est_usd REAL NOT NULL, note TEXT
);
CREATE INDEX idx_spend_ts ON spend_ledger(ts);
CREATE INDEX idx_spend_proj ON spend_ledger(project_id);
-- Response cache for repeatable model calls (research extraction, judging, vision QA).
CREATE TABLE model_cache (
  key TEXT PRIMARY KEY, purpose TEXT NOT NULL, model TEXT NOT NULL, text TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, hits INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_mcache_exp ON model_cache(expires_at);
-- Vectors for semantic search over facts, graph nodes, concepts, references and comment themes.
CREATE TABLE embeddings (
  brand_id TEXT NOT NULL, ref_kind TEXT NOT NULL, ref_id TEXT NOT NULL, model TEXT NOT NULL, dim INTEGER NOT NULL, vector BLOB NOT NULL, text_hash TEXT NOT NULL, label TEXT NOT NULL, updated_at TEXT NOT NULL,
  PRIMARY KEY (brand_id, ref_kind, ref_id)
);
-- Scheduled research watches (competitors, trends) and post-publication result collection.
CREATE TABLE watches (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, kind TEXT NOT NULL, every_hours INTEGER NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
  next_run_at TEXT NOT NULL, last_run_at TEXT, last_run_id TEXT, last_summary TEXT, created_at TEXT NOT NULL, UNIQUE(brand_id, kind)
);
-- Weekly content plans, approved in one go.
CREATE TABLE content_plans (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, week_start TEXT NOT NULL, status TEXT NOT NULL, rationale TEXT NOT NULL DEFAULT '',
  approval_id TEXT, workflow_id TEXT, budget_usd REAL, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE content_plan_items (
  id TEXT PRIMARY KEY, plan_id TEXT NOT NULL REFERENCES content_plans(id) ON DELETE CASCADE, brand_id TEXT NOT NULL, day TEXT NOT NULL, platform TEXT NOT NULL, preset TEXT NOT NULL,
  deliverables TEXT NOT NULL, duration_sec INTEGER, brief TEXT NOT NULL, goal TEXT, archetype TEXT, why TEXT NOT NULL DEFAULT '', evidence TEXT NOT NULL DEFAULT '[]', project_id TEXT, status TEXT NOT NULL
);
-- Studio prompt variants (A/B tested on fixed briefs before the owner promotes one).
CREATE TABLE prompt_variants (
  id TEXT PRIMARY KEY, stage TEXT NOT NULL, name TEXT NOT NULL, addendum TEXT NOT NULL, status TEXT NOT NULL, approval_id TEXT, created_at TEXT NOT NULL, promoted_at TEXT
);
CREATE TABLE studio_eval_runs (
  id TEXT PRIMARY KEY, variant_id TEXT, stage TEXT, status TEXT NOT NULL, results TEXT NOT NULL DEFAULT '[]', summary TEXT, error TEXT, created_at TEXT NOT NULL, ended_at TEXT
);
`,
  },
  {
    id: 12, name: 'production_safety',
    sql: `
-- Paid media as a ledger of reservations: a slot reserves its estimate before the call (atomic with the cap check), then the
-- reservation is settled. 'unknown' = the call may have been charged (crash/timeout after sending) and still counts.
ALTER TABLE spend_ledger ADD COLUMN status TEXT NOT NULL DEFAULT 'charged';
ALTER TABLE spend_ledger ADD COLUMN slot TEXT;
ALTER TABLE spend_ledger ADD COLUMN attempt INTEGER;
ALTER TABLE spend_ledger ADD COLUMN request_id TEXT;
ALTER TABLE spend_ledger ADD COLUMN updated_at TEXT;
CREATE INDEX idx_spend_slot ON spend_ledger(project_id, slot);
`,
  },
  {
    id: 13, name: 'brand_xray',
    sql: `
-- Brand X-Ray: a free read of a brand's public website (rules first, an optional model on top), stored as one report per run.
CREATE TABLE xray_reports (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL, url TEXT NOT NULL, input TEXT NOT NULL, status TEXT NOT NULL, stage TEXT, progress INTEGER NOT NULL DEFAULT 0,
  report TEXT, error TEXT, job_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_xray_brand ON xray_reports(brand_id, created_at);
`,
  },
  {
    id: 14, name: 'provider_bills',
    sql: `
-- The amount on each provider's real invoice, typed in by the owner, to compare with Ovelle's own estimate.
CREATE TABLE provider_bills (
  id TEXT PRIMARY KEY, month TEXT NOT NULL, provider TEXT NOT NULL, actual_usd REAL NOT NULL, note TEXT, created_at TEXT NOT NULL,
  UNIQUE(month, provider)
);
`,
  },
  {
    id: 15, name: 'studio_craft',
    sql: `
-- How a video was made in the research or idea mode: brief research run, the owner's idea and its versions, the script tournament.
ALTER TABLE creative_projects ADD COLUMN craft TEXT;
`,
  },
  {
    id: 16, name: 'spend_credits',
    sql: `
-- Subscription credits held or spent by a media call (Higgsfield through its CLI), next to the dollar estimate.
ALTER TABLE spend_ledger ADD COLUMN credits REAL;
`,
  },
  {
    id: 17, name: 'higgsfield_account',
    sql: `
-- A signed-in Higgsfield account for the hosted app: the access and refresh tokens are encrypted (AES-256-GCM, like every other
-- credential); the columns beside them hold no secret. One row per workspace database, and every user has their own database.
CREATE TABLE higgsfield_account (
  id INTEGER PRIMARY KEY CHECK (id = 1), ciphertext TEXT NOT NULL, iv TEXT NOT NULL, tag TEXT NOT NULL,
  client_id TEXT NOT NULL, token_endpoint TEXT NOT NULL, revocation_endpoint TEXT, expires_at TEXT NOT NULL,
  hf_workspace_id TEXT, connected_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
`,
  },
  {
    id: 18, name: 'concept_device',
    sql: `
-- How an idea surprises (a creative device such as twist_ending or deadpan) and its unexpected turn, so later projects of the
-- brand can lean away from devices it used recently instead of making the same kind of video again.
ALTER TABLE creative_concepts ADD COLUMN device TEXT;
ALTER TABLE creative_concepts ADD COLUMN twist TEXT;
`,
  },
  {
    id: 19, name: 'growth_loop',
    sql: `
-- Watch-time curve of a post ([{t, pct}], seconds and share of viewers still watching), when the platform or the owner's export has one.
ALTER TABLE content_items ADD COLUMN retention TEXT;
-- Hook tests: one finished video rendered with 3–5 different openings, posted separately; the best-held opening seeds the next round.
CREATE TABLE hook_tests (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, project_id TEXT NOT NULL, round INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL, variants TEXT NOT NULL DEFAULT '[]', job_id TEXT, approval_id TEXT, verdict TEXT, next_brief TEXT, next_project_id TEXT, error TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_hook_tests ON hook_tests(brand_id, project_id);
-- Live trend signals: every sighting of a trend in a feed, so how fast it is rising (or fading) can be measured over time.
CREATE TABLE trend_signals (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, source TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL,
  url TEXT, value REAL, rank INTEGER, seen_at TEXT NOT NULL
);
CREATE INDEX idx_trend_signals ON trend_signals(brand_id, key, seen_at);
CREATE TABLE trend_sources (
  brand_id TEXT PRIMARY KEY REFERENCES brands(id) ON DELETE CASCADE, geo TEXT, feeds TEXT NOT NULL DEFAULT '[]', every_hours INTEGER NOT NULL DEFAULT 6, enabled INTEGER NOT NULL DEFAULT 1,
  next_run_at TEXT, last_run_at TEXT, last_summary TEXT
);
-- The owner's own true stories (the strangest request, the mistake that became a feature…): the most specific material for ideas.
CREATE TABLE owner_stories (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, question TEXT NOT NULL, answer TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
-- Film it yourself: the owner's own take for each shot of a project's shot list.
CREATE TABLE shoot_takes (
  id TEXT PRIMARY KEY, brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE, project_id TEXT NOT NULL, shot INTEGER NOT NULL, media_asset_id TEXT NOT NULL,
  created_at TEXT NOT NULL, UNIQUE(project_id, shot)
);
`,
  },
];
