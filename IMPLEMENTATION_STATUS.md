# Foundry — implementation status

Legend: ✅ done and tested · 🟡 partial · ⛔ blocked (needs credentials/network) · ⬜ not started.
"Tested" means covered by the automated suite (`npm test`, 120+ tests, mock model) unless stated otherwise. Nothing here has been run against a real Claude/Firecrawl/Zernio/Ollama account from this environment.

## Phase 1 — Architecture map (current system)

```
apps/web (React 18, R3F)                     apps/runtime (Node 22, Express 5, SQLite WAL)
 ├─ 3D office (office/*) ◀─SSE events─┐       ├─ api/            server.ts, harnessRoutes.ts, envRoutes.ts, brandRoutes.ts (113+ routes)
 ├─ pages (panels/*)                  │       ├─ orchestration/  engine (DAG, review loop, recovery), planner, chat
 └─ store.ts (zustand)  ──REST──▶     │       ├─ agents/         runner (checkpointed ReAct loop), prompts, agentStore
                                      │       ├─ harness/        sessions, context builder, profiles/skills, versions, replay, evals, improvement
                                      │       ├─ providers/      gateway (fallback chains, budgets), OpenAI-compat (OpenAI/Groq/OpenRouter/Ollama/custom), Gemini, Anthropic, mock
                                      │       ├─ tools/          registry, executor (policy + approvals), web_search, fetch_url (SSRF-guarded), files, reports, email
                                      │       ├─ security/       SecretBox (AES-256-GCM), policy, grants, credential proxy, injection guard, kill switch
                                      │       ├─ services/       presence, messages, approvals, memory (FTS5), usage, recovery, trace, env (UI-entered keys), brands
                                      └───────┴─ db/             migrations 1–4 (see below), event bus with replay
packages/shared — DTOs, zod schemas, permissions, office layout, harness contracts
```

## Feature / gap analysis against the brand-intelligence spec

| Area | Status | Notes |
|---|---|---|
| 3D office, six agents, real-event-driven animation | ✅ | Rocketbox humans + mocap clips; verified by screenshots in `docs/screenshots/` |
| Agent orchestration, A2A messages, approvals, recovery, traces, harness lab, evals, memory | ✅ | existing, tested |
| BYOK model providers incl. **Claude (Anthropic)** and **Ollama** | ✅ adapters / ⛔ live | keys encrypted, never returned; budgets + fallbacks exist. Live calls not possible here |
| Env & Keys tab | ✅ | now also accepts `FIRECRAWL_API_KEY`, `ZERNIO_API_KEY` |
| **Brand workspaces** (create/edit/archive/delete, brand switcher, isolation of workflows & memory) | ✅ (phase 2) | migration 4; `/api/brands`; Brands page; workflows and memories carry `brand_id`; tests for isolation |
| Firecrawl connector | 🟡 | key in Env & Keys (encrypted); read-only test `GET /v2/team/credit-usage` (endpoint taken from the official `@mendable/firecrawl-js` SDK); unit-tested with a fake server; **never called for real** (host unreachable from this sandbox); research engine not yet using it |
| Zernio connector (accounts, posts, metrics, publishing) | 🟡 | key in Env & Keys (encrypted); read-only test `GET https://zernio.com/api/v1/accounts` (from the official `@zernio/node` SDK); unit-tested with a fake server; **never called for real**; no ingestion/publishing yet |
| Brand research engine (15 staged, traceable stages, coverage report) | ⬜ | next phase |
| Sources / evidence / extracted facts tables | ⬜ | next phase |
| Social ingestion, content library | ⬜ | depends on Zernio |
| Video analysis (FFmpeg) / transcription (whisper) | ⬜ | `ffmpeg`/`ffprobe` present in this container; faster-whisper not installed |
| Comment / audience intelligence | ⬜ | |
| Knowledge graph (nodes, edges with evidence + confidence, UI) | ⬜ | planned on SQLite tables + FTS5 |
| Competitor intelligence | ⬜ | |
| Campaign Studio + explainable 100-point score | ⬜ | |
| Content production, calendar & publishing | ⬜ | publishing must go through approvals (existing mechanism) |
| Performance & learning loop, reports | ⬜ | |
| Onboarding flow | 🟡 | Env & Keys + setup wizard exist; brand step added to Brands page |
| Docker Compose deployment, hosted guide | ⬜ | local `npm run build && npm start` documented |

## Database gap analysis

Present: workspaces, users, agents, providers/credentials, workflows/tasks/messages, approvals, memory (FTS5), traces, harness, evals, env_values, **brands (migration 4)**.
Missing for the spec: brand_guidelines, brand_products, competitors, social_accounts, research_runs/stages, sources/source_fetches, extracted_facts, evidence, content_items, media_assets, video_analysis/transcripts/keyframes, comment_records/themes, audience_insights, trends, campaigns/concepts/assets, publishing_jobs, performance_snapshots, knowledge_nodes/edges/evidence, jobs/job_checkpoints.

## Integration gap analysis

| Integration | Storage of key | Test endpoint | Real calls | Blocker |
|---|---|---|---|---|
| Anthropic Claude | ✅ | ✅ | ⛔ not run | needs user key |
| Ollama | ✅ (base URL) | ✅ | ⛔ not run | no Ollama here |
| Firecrawl | ✅ | ✅ (`POST /api/env/verify/firecrawl`, mock-tested) | ⛔ not run | host not reachable from this sandbox; needs user key |
| Zernio | ✅ | ✅ (`POST /api/env/verify/zernio`, mock-tested) | ⛔ not run | host not reachable from this sandbox; needs user key |
| FFmpeg | — | ✅ detected in health | not used yet | — |

## Implementation plan (remaining phases, in order)
4 Brand research engine (sources, evidence, facts, coverage) → 5 Zernio ingestion + content library → 6 FFmpeg/whisper video + comment intelligence → 7 knowledge graph + evidence engine + UI → 8 audience & competitors → 9 Campaign Studio + scoring → 10 production + publishing via approvals → 11 performance/learning → 12–15 harness profiles, security review, Docker, end-to-end tests.
