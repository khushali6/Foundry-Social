# ◆ Foundry — Autonomous work. Human control.

Foundry is a **local-first AI marketing studio**. You write a short creative brief; a small team of AI colleagues gathers evidence about your brand, pitches original concepts, writes a script timed to your duration, critiques it (at most three rounds, each with a stated reason), and asks for your approval before anything paid is generated. Then it produces images, video and voice-over at the exact platform size, checks them, and hands you a report with real file links. You watch it happen in a casual 3D startup office. Anything externally visible or paid waits for your approval, enforced by the backend.

* **Real execution, not a demo.** Every caption, animation, speech bubble and screen in the office is derived from backend events. If an agent is idle, it looks idle.
* **Bring your own key.** OpenAI, Gemini, Groq, OpenRouter, Anthropic, local Ollama, or any OpenAI-compatible endpoint. No Foundry account, no paid infrastructure; keys stay on your machine, encrypted.
* **An agent harness you can inspect and improve.** Every run has a trace (prompt, context sources, tool I/O), a pinned versioned configuration, deterministic output checks, replay without side effects, an evaluation lab and a human-gated improvement loop — see [`docs/HARNESS.md`](docs/HARNESS.md).
* **A seven-person studio team.** Mira (Creative Director), Noah (Research Lead), Bobo (Ideation), Ava (Critic & QA), Nia (Strategist), Leo (Production) and Pip (intern: read-only research tools, no publishing or dangerous permissions). All are configurable, and you can add your own.
* **Honest by construction.** Concept scores are a transparent weighted rubric, not a prediction of reach or virality. Evidence is cited or the gap is shown. A missing key is reported by name, never faked.

## Quick start

Requirements: **Node.js ≥ 20** (developed on 22), npm.

```bash
git clone <this repo> foundry && cd foundry
npm install
npm run build
npm start            # → http://127.0.0.1:4777
```

Open the URL, then open the **Env** tab: paste your provider key(s) (and optional Brave/Tavily search keys or SMTP settings), pick a model, and press **▶ Save & run** — Foundry verifies the model with a real call and drops you in the office with the New mission box open. (The first-run wizard does the same for a single provider; Ollama needs no key.)

Development (hot reload): `npm run dev` → UI on <http://127.0.0.1:5173> (proxies `/api` to the runtime on :4777).

Optional configuration lives in `.env` (see [`.env.example`](.env.example)); nothing there is required.

## What you get

| Area | What it does |
|---|---|
| **Office** (default) | Isometric pixel-art night loft (React Three Fiber, orthographic camera rendered at low resolution and upscaled with nearest-neighbour): six desks, sofa + media wall (live mission board), vending machine, crates, glass wall with city skyline and the “Foundry Social” neon sign, task board. Agents are procedurally drawn pixel sprites (hair, glasses, headphones, cap…) whose frames — typing, reading, thinking, talking, waving for approval, head-shaking on errors, jumping with confetti — are chosen **only** from real backend status; the speech-bubble glyph (pencil, chart, magnifier, rocket…) reflects what the agent is actually doing. Pan / zoom, focus an agent, reset view, **Pixel ⇄ Smooth** rendering toggle, effects toggle; rendering pauses when the tab is hidden. |
| **Env** | One place for every key: AI providers (OpenAI, Anthropic, Gemini, Groq, OpenRouter, custom OpenAI-compatible, Ollama), search (Brave, Tavily, SearXNG), SMTP. Values are sent once to the local backend, stored AES-256-GCM encrypted, **never returned** (only `••••last4` + where the value comes from: Foundry / .env / not set), deletable, audited by name only. A readiness checklist and **Save & run** verify the model with a real call. Paste a `.env` to import. |
| **Characters** | Six distinct procedural 3D characters with: name + role chip, live caption, speech bubble (from real messages), status ring, and animations for idle, walking, running, typing, reading, thinking, talking, listening, collaborating, presenting, waiting-for-approval, blocked/error, celebrating and paused. They path-find to colleagues' desks to hand over work. |
| **Agent profile** | Click a character: objective, current task + progress, status, history, messages, memory, tools & per-agent permissions, model/fallback/temperature/budgets, errors & recovery, pause/resume/retry, and direct chat ("Mira, help Noah with the research" goes through the real agent system and can create real tasks). |
| **Workflows** | The executable task graph (DAG) with owners, state, retries, revisions, checkpoints, recovery log, deliverables, execution history; per-task retry with guidance. |
| **Approvals** | Central inbox for gated actions and escalations: inspect the exact proposed action, approve / reject / request changes. Decisions are persisted and audited. |
| **Activity** | Real-time, persisted feed: messages, tasks, tool calls, model calls, errors, retries, approvals, deliverables (filterable). |
| **Analytics** | Task success/failure, utilization, durations, tokens, estimated cost (only when you set model prices), rate limits, recovery stats. |
| **Memory** | Inspect, search, add, correct, delete, expire; retrieval is relevance-ranked, never "dump everything". |
| **Harness Lab** | Edit versioned harness profiles (context budget, compaction, tool allow/deny, network allow-list, verification rules, routing), skills, version history with diff and rollback; policy-simulation matrix; security timeline, credential-use log and the **kill switch**. |
| **Traces** | Span timeline of every workflow: model calls with the exact prompt, context sources with token counts, decisions, tool calls, approvals, retries, security events; per-session pinned versions; replay (recorded or live model) with zero side effects. |
| **Evals** | Repeatable benchmarks in an isolated eval mode; deterministic assertions plus an optional labelled model judge; compare models or harness versions per case. |
| **Improve** | Failure clusters → bounded proposals → regression suite → baseline-vs-candidate evaluation → your approval → deploy → monitor → rollback. |
| **Settings** | Providers/keys/models/fallbacks/per-agent models, agents, permission matrix, budgets & limits, tools/search/email, notifications & appearance, backups. |

## Creative studio (Studio → Projects)

1. **Brief.** Choose a platform and placement (Instagram 1080×1350 / 1080×1080 / 1080×1920, LinkedIn 1200×627 / 1200×1200 / 1080×1350, TikTok, YouTube Shorts), the deliverables (image, carousel, video, voice-over) and, for timed work, a duration.
2. **Evidence.** Pip and Noah assemble grounded facts, evidence-backed trends, comment themes and competitors from the brand's research. No model call is made here, and gaps are listed.
3. **Ideas.** Bobo pitches original concepts in one model call. Near-duplicates of earlier ideas, restricted topics and overused archetypes are rejected with the reason. Nia picks the strongest by the visible rubric (evidence 30%, novelty 20%, brand fit 25%, format fit 15%, safety 10%).
4. **Script and critique.** Mira writes beats timed to the duration (±10% at a natural speaking pace), and Ava reviews. Deterministic rule checks cover timing, the hook within 3 s, caption limits, restricted terms, risky claims and unsupported numbers. There are at most 3 iterations, each recording why it ran.
5. **Your approval.** You see the production plan: provider, estimated cost or "skipped: missing KEY" per deliverable, plus unresolved issues. You can approve, request changes, switch concept or reject.
6. **Production and QA.** Each paid slot is generated once (idempotent across retries) and cropped to the exact placement size with ffmpeg. QA checks the stored file's dimensions and duration. The report lists assets, iterations, model calls and cost.

Per-job default models (research, ideation, scripting, critique, strategy, chat) and preferred media providers are set on **Settings → Providers**, along with gateway health (circuit breakers, queues, retry budget) and recent calls with request IDs.

## How it works

```
Owner objective ─► Mira plans (JSON DAG, validated + auto-repaired) ─► tasks with dependencies
   │                                                                         │
   │   ┌───────────── parallel where independent ─────────────┐              │
   │   ▼                       ▼                       ▼      ▼              │
   │ Noah (tools)           Bobo (ideas)            Nia (drafts)             │
   │   └───────────────┬───────┴───────────────────────┘                     │
   │                   ▼                                                      │
   │              Ava reviews ──revise──► owner agent fixes ──► re-review    │
   │                   │pass                                                  │
   │                   ▼                                                      │
   │              Leo delivers ── send_email ⇒ ⏸ approval inbox ⇒ owner      │
   ▼                                                                          │
 3D office ◄── persisted event stream (SSE) ◄── every state change ◄──────────┘
```

* **Agents** run a checkpointed ReAct-style loop: one JSON action per model turn (`tool` or `final`). The transcript is persisted after every step, so a crash/restart resumes mid-task without re-running finished tool calls.
* **Agent-to-agent communication** is a persisted message bus (assignment, acceptance, completion, help request/response, review request, feedback, escalation…), linked to tasks, given to receivers as context, with per-task help limits and a per-workflow chatter cap to prevent loops.
* **Reliability engine** classifies failures (rate limit, timeout, network, 5xx, auth, context overflow, malformed JSON, invalid deliverable, tool failure, budget…) and applies: exponential backoff + jitter (honouring `Retry-After`), prompt shrinking on context overflow, fallback models, JSON/deliverable repair prompts, task retries, **diagnosis by another agent and reassignment**, then **escalation to you**. Every step is recorded (`recovery_attempts`) and shown in the UI. Failed tasks are never silently marked successful, and workflows never complete while a task has failed.
* **Permissions** — four levels per capability (`autonomous`, `notify`, `approval`, `restricted`), workspace defaults overridable per agent. Defaults: research/read/write/draft/report = autonomous; delete files, send email, publish = approval; spend money = restricted. Restricted tools are hidden from the model *and* refused by the executor; approval is re-verified in the database immediately before a gated tool executes.
* **Memory** — SQLite FTS5 (BM25) blended with importance and recency; agent-private and shared scopes; source attribution; editable/deletable; retention controls.

## Brand intelligence & marketing

Foundry includes a brand-intelligence platform built on the same office, agents, approvals and traces:

- **Research Center** — a 15-stage, resumable research run per brand (website, products, market, competitors, social presence, content, comments, audience, trends, knowledge graph, opportunities, synthesis) with a coverage report that says exactly what was *not* analysed and why.
- **Evidence first** — every fact is a verbatim quote from a stored source; statements are labelled *stated*, *observed*, *interpretation*, *hypothesis* or *prediction*. Ungrounded model output is discarded.
- **Knowledge Graph** — evidenced relationships with confidence, method and correction history; interactive explorer with search, neighbourhoods, paths and export.
- **Social** — authorized accounts via Zernio (or CSV import), content library, FFmpeg video analysis, aggregate PII-redacted comment intelligence, audience and competitor intelligence.
- **Campaigns** — Campaign Studio with an explainable 100-point opportunity score (adjustable weights), production with Ava's QA, an approval-gated publishing calendar, and a performance/learning loop.
- **Reports** — frozen, print-to-PDF reports with methodology, coverage, limitations and sources; CSV exports.

It works with **no paid API configured** (deterministic extraction, labelled templates, direct website fetching, CSV import). Optional: a model (Claude, OpenAI, Gemini, Ollama…), Firecrawl, Zernio, ffmpeg, a local whisper engine. Monthly hard limits for metered services live under **Settings → Budgets**. See `IMPLEMENTATION_STATUS.md` for exactly what is tested and what has not been run against live services.

## Interface

A single design system covers every page (see `IMPLEMENTATION_STATUS.md` §7); screenshots are in `docs/screenshots/redesign/`. A standalone cinematic landing page lives at `apps/web/public/landing/index.html`.

## Deployment

Local: `npm run build && npm start`. Docker: `docker compose up -d --build` (published on 127.0.0.1 only). Remote/hosted access needs an authenticating reverse proxy — read `docs/DEPLOYMENT.md` first.

## Project layout

```
apps/runtime    Node + TypeScript backend: Express API + SSE, SQLite, engine, agents, providers, tools, memory
apps/web        React + Vite + React Three Fiber UI
packages/shared Typed contracts: events, DTOs, request schemas (zod), permissions, office layout
scripts/        backup / restore
docs/AUDIT.md   Project audit, architecture decisions, definition-of-done status, known limitations
```

Key backend modules (`apps/runtime/src`): `harness/` (context builder, ports, sessions, profiles/skills, versions, rules, replay, evals, improvement), `security/` (policy, grants, credential proxy, guard), `orchestration/` (engine, planner, stores, chat), `agents/` (runner, prompts, store), `providers/` (OpenAI-compatible, Gemini, Anthropic adapters, gateway: retry/fallback/limits/usage), `tools/` (registry, executor, builtin tools, SSRF-safe fetch, search, mailer), `services/` (memory, approvals, messages, presence, usage/budgets, recovery, settings, audit), `db/` (migrations), `events/` (persisted event bus), `security/` (AES-GCM, redaction).

### Event stream

`GET /api/events/stream?after=<seq>` (SSE; also honours `Last-Event-ID`). Every event is persisted first, so the UI recovers after refresh/reconnect. Types: `agent.status_changed`, `agent.message_created`, `agent.task_started|completed|failed`, `agent.moved`, `workflow.created|started|plan_created|paused|resumed|completed|failed|cancelled|needs_attention`, `task.created|updated|revision_requested`, `approval.requested|resolved`, `tool.started|completed|failed|denied`, `model.call_started|completed|failed`, `recovery.started|completed`, `deliverable.created`, `memory.changed`, `budget.exceeded`, `system.notice`. Schema: `packages/shared/src/types.ts`.

### Database

SQLite (WAL, foreign keys, indexes) with append-only migrations (`apps/runtime/src/db/migrations.ts`, applied automatically; `npm run migrate` to run manually). Tables: users, workspaces, settings, agents, agent_configs, credentials (encrypted), model_providers, model_configs, tool_definitions, workflows, workflow_executions, tasks, task_dependencies, task_checkpoints, agent_messages, memory_records (+FTS), config_versions, config_pointers, harness_profiles, skills, harness_sessions, trace_spans, context_records, security_events, eval_suites/cases/runs/results, improvement_proposals, replay_runs, credential_use, approval_requests, approval_decisions, tool_executions, execution_events, recovery_attempts, usage_records, deliverables, audit_logs.

## Security model

* Binds to `127.0.0.1` only; **Host-header allow-list** (DNS-rebinding defence) and a strict CORS allow-list. There is no login — it is a single-owner local app; don't expose it to a network without a trusted proxy/VPN.
* API keys: encrypted at rest (AES-256-GCM; key in `data/master.key` mode 0600 or `FOUNDRY_MASTER_KEY`), **never returned by any API** (only `••••last4`), never sent to the browser, redacted from logs/errors/events. Keys can come from env vars instead. You can delete a stored key at any time.
* `fetch_url` is SSRF-hardened: http(s) only; private/loopback/link-local targets are blocked at **connect time** (so DNS rebinding can't bypass it) and on every redirect; size/time limits.
* Workspace file tools are jailed to `data/workspace` (no `..`, absolute paths or symlink escapes). **No arbitrary shell execution exists.**
* Tool arguments are schema-validated; every tool call is recorded (`tool_executions`) and audited.

## Testing

```bash
npm test                 # 190 tests, mock model and local fake servers: no API credits used
npm run typecheck        # shared + runtime + web
npm run test:integration # real-provider tests (skipped unless you opt in, spends YOUR credits):
FOUNDRY_IT_PROVIDER=groq FOUNDRY_IT_MODEL=<model-id> FOUNDRY_IT_API_KEY=<your key> npm run test:integration
```

The mock-model suite covers: the full end-to-end scenario (plan → parallel research → review finds an issue → revision → re-review → approval-gated email → delivery), dependencies, parallel vs sequential execution, communication & loop limits, **harness: traces, pinned sessions, context budgeting & compaction, grounding rules, policy/grants/credential proxy, kill switch, replay without side effects, evaluation reproducibility, regression detection, improvement approval & rollback**, agent creation/assignment, per-agent models, API failures, rate limiting, retry/backoff, model fallback, context overflow, malformed output, reassignment, escalation, budgets, pause/resume/stop, **restart recovery** (resume from checkpoint, pending approvals survive), approval enforcement, tool permissions, SSRF/path sandboxing, secrets handling, memory retrieval, provider adapters against a fake HTTP server, HTTP API and SSE replay.

`apps/runtime/tests/uiHarness.ts` boots the real runtime with a scripted mock model so you can see the UI work without credits: `cd apps/runtime && npx tsx tests/uiHarness.ts` → <http://127.0.0.1:4777> (test mode is labelled in the UI; the mock model is never offered in the product).

## Backup & restore

```bash
npm run backup                              # consistent snapshot → data/backups/foundry-<time>.db (safe while running)
npm run restore -- data/backups/foundry-….db  # stop Foundry first; current DB is kept as *.before-restore-*
```
Also back up `data/master.key` (or remember `FOUNDRY_MASTER_KEY`), otherwise stored API keys can't be decrypted (just re-enter them). Workspace files/deliverable exports are in `data/workspace/`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "No AI model is configured" | Open the **Env** tab, add a key and press Save & run (or use Settings → AI models). Foundry never fakes AI output. |
| Provider test fails with `auth` / `rate_limit` / `bad_request` | Wrong/expired key, free-tier limit reached, or wrong model id. The error text from the provider is shown (keys redacted). |
| Agents keep failing with `invalid_json` | The chosen model is too weak at following a strict JSON protocol; pick a stronger one (or set it as that agent's model). |
| Web search returns rate-limit errors | DuckDuckGo throttles automated clients. Add a Brave/Tavily key in the **Env** tab, or choose SearXNG (Settings → Tools). |
| Approved email fails "SMTP is not configured" | Set `SMTP_*` in `.env` and restart. Drafts work without SMTP; nothing is ever sent without approval. |
| Blank/slow 3D view | Switch to low-performance mode (✦/◇ button), enable hardware acceleration, or close other GPU-heavy tabs. Rendering pauses automatically when the tab is hidden. |
| Port in use | Set `FOUNDRY_PORT`. |
| `better-sqlite3` fails to install | Needs a prebuilt binary or a C++ toolchain; use a supported Node LTS. |

## Known limitations

See [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) and [`docs/AUDIT.md`](docs/AUDIT.md#known-limitations-and-what-was-not-verified). Notably:

* Real model providers, the live OpenAI / Imagen / Veo / TTS / ElevenLabs media APIs, live web search and SMTP were not exercised in the build environment. They are covered by request-shape tests against local fake servers and an opt-in integration test.
* The Higgsfield adapter is interface-only and disabled.
* Circuit-breaker state is in memory and resets on restart.
* Videos longer than one provider clip (~8 s for Veo) are not stitched together automatically.

## License

MIT.

## Credits (3D assets)
Characters and animations: [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox) (© 2020 Microsoft, MIT). “Glam Velvet Sofa” and “Diffuse Transmission Plant” (by Eric Chadwick) from the [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets), CC BY 4.0. “Sheen Chair” (Khronos) and the Kenney City Kit, CC0. Everything else in the office is modelled procedurally in this repo. Details and hashes: `apps/web/public/assets/LICENSES.md`.
