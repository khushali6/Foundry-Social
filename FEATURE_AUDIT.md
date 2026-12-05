# Foundry — Feature Audit (before the studio transformation)

Baseline when the audit was taken: branch `studio-transformation` at `17fcd2a`. `npm run typecheck` reported 0 errors and the runtime tests passed 143/143 across 19 files.
Every row below comes from reading the code and running the existing tests. No row is a guess.

## Working

| Area | Evidence |
|---|---|
| Durable job queue (`intel/jobs.ts`) | SQLite rows with leases, heartbeats, checkpoints, idempotency keys, retries with backoff, cancellation and dead-letter. Covered by `reliability.test.ts`. |
| Workflow engine (`orchestration/engine.ts`) | Plans tasks and limits parallelism (`maxParallelTasks`). Supports abort and timeout per task, a diagnose → reassign recovery path and an approvals gate. Covered by `orchestration.test.ts` and `e2e.test.ts`. |
| Approvals | Enforced in the backend. `publish.post` refuses to run without an approved approval. |
| Research pipeline (15 stages) | Website crawl, search, extraction to facts with evidence quotes, grounding and contradiction checks. Covered by `intel.test.ts`. |
| Evidence / facts | Every fact keeps its source URL, quote, method, confidence and status (`grounded` / `unverified` / `rejected`). |
| Provider adapters | OpenAI-compatible (OpenRouter, OpenAI, Groq…), Anthropic, Gemini and Ollama. Keys are redacted from errors. |
| Usage / budgets | Usage is recorded for every call, and task, workflow and agent token budgets are checked before each call. |
| Env / keys UI | Status per key, verification, one-click OpenRouter connect (PKCE), and a Zernio check that lists connected accounts. |
| Zernio social sync / publishing | Real API client. Publishing goes through the job queue and the approval gate. |
| Media analysis | ffmpeg probe, scenes, frames and transcript (when a key is present). |
| Office scene | R3F scene, Rocketbox characters (MIT), and presence driven by real bus events (`services/presence.ts`). |
| Traces, evals, replays, improvement proposals | Have their own tests and pass them. |

## Partially working

| Area | Problem |
|---|---|
| Model gateway (`providers/gateway.ts`) | Retries, fallback and context shrinking work. **Missing:** no request ID; no dedup of identical in-flight calls; concurrency is limited per provider only (fixed at 4 or 1), not per model; no circuit breaker; no overall retry budget. |
| Error taxonomy (`errors.ts`, `providers/http.ts`) | There is no `quota` kind or `refusal` kind. HTTP 402 or "insufficient credits" falls into `bad_request`. A 429 caused by `insufficient_quota` is classified as `rate_limit`, so it is retried with backoff on every attempt and every agent: a retry storm against an account that cannot succeed. |
| Campaign Studio (`intel/campaigns.ts`) | Generates scored concepts. **Missing:** no critique loop or iteration limit, no fit between script and requested duration, no diversity tracking. Scores look like predictions even though they are heuristics. |
| Production (`intel/production.ts`) | Writes caption and script drafts, and Ava QA reviews them. **Missing:** no image, video or audio generation at all. `PLATFORM_SPECS` holds only text limits, with no pixel dimensions. |
| Knowledge graph (`intel/graph.ts`) | Upsert by normalised label works, as do evidence, corrections and history. Problems are listed under Broken. |
| Navigation | About 30 pages in 6 groups. Mission-centric. Too much for a first-time user. |
| Agents | Mira, Noah, Bobo, Ava, Nia and Leo exist with tool permissions, but they have no personality metadata and there is no intern role. |

## Broken

| Area | Problem | Impact |
|---|---|---|
| Gateway limiter | `Limiter.acquire` ignores the `AbortSignal` while a call waits for a slot. A cancelled task keeps its place in the queue and then runs the model call anyway. | Wasted paid calls after the user presses Stop. |
| Quota exhaustion | Retried as `rate_limit` (see above). | Retry storm, slower failure, more cost. |
| Trend nodes (`research.ts` `stTrends`) | Any search result that yields *any* fact becomes a `trend` node labelled with the **page title** (for example "10 Best Skincare Brands of 2026 – Blog"). | The graph shows fake trends. This contradicts "no fake evidence". |
| Audience node (`stGraph`) | Always creates a synthetic "<Brand> audience" node with an edge marked `method: 'structural'`, even when the brand profile states no audience. | An invented entity in the graph. |
| Edge kind | Edges do not record whether they are fact, hypothesis or stated, and they have no run id, first-seen or last-seen. Insight hypotheses and grounded facts look the same. | No way to tell fact from hypothesis, as Part 6 requires. |
| Stale edges | When a later run no longer supports an edge, it stays `active` forever. | The graph only grows. Outdated claims never retire. |
| Product duplicates | "Glow Serum", "The Glow Serum" and "glow serum 30ml" become three product nodes. | Duplicate nodes. |
| Missions as the main UX | "New mission" asks for a free-text objective and hands it to a generic planner. There is no structured creative workflow, no approval point before paid media, and no final report with links. | It does not match how a marketing studio works. |

## Not present at all (required by the spec)
- Image, video and TTS generation adapters, with capability-based selection and platform pixel presets.
- Creative project entity (request → research → concepts → scripts → critique ≤3 → approval → production → QA → report).
- Concept diversity tracking across projects.
- Pip (intern agent), agent personalities, emotion states driven by events, rate-limited banter.
- Startup office zones (bean bags, play zone, presentation area).
- Choice of default model per job type in the UI.
