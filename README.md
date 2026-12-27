# Ovelle

**A local AI marketing studio.** Enter your website and a team of four AI teammates reads it, tells you what your brand is missing, pitches ideas, writes and compares scripts, and makes short videos. You approve every step, and nothing paid is made until you approve the plan and its cost.

Ovelle runs on your own computer. It works with no AI key at all (built-in rules). Install [Ollama](https://ollama.com/download) and Ovelle uses it automatically for better-written ideas, or add your own key for Claude, OpenAI, Gemini, Groq or OpenRouter. Keys stay on your computer, encrypted.

![Ovelle landing page](docs/screenshots/01-landing.webp)

## Quick start

You need **Node.js 20 or newer** (developed on 22) and npm.

```bash
git clone <repo-url> ovelle
cd ovelle
npm install
npm run build
npm start
```

Open <http://127.0.0.1:4777>. The landing page is at <http://127.0.0.1:4777/site/>.

The first screen asks for your website, what you sell and where you post. No website handy? Press **See a demo** to try it with a made-up coffee brand.

For development with hot reload, run `npm run dev` and open <http://127.0.0.1:5173> (it forwards `/api` to the runtime on port 4777).

Optional settings live in `.env` (copy [`.env.example`](.env.example)). Nothing in it is required.

## Your data stays on your computer

Everything you make (brands, X-Rays, ideas, projects, videos, keys and settings) is saved in the `data/` folder next to the code:

| Path | What it holds |
|---|---|
| `data/ovelle.db` | The database (SQLite): brands, projects, ideas, scripts, approvals, history |
| `data/master.key` | The key that encrypts your saved API keys |
| `data/workspace/` | Files the team makes: images, videos, voice-overs, exports |

* **A fresh copy always starts empty.** `data/` is listed in `.gitignore`, so your projects are never committed or pushed, and anyone who clones the repo starts with a new, empty studio.
* **Your projects survive restarts.** Stop and start Ovelle as often as you like; everything is still there.
* **Keep it somewhere else** by setting `OVELLE_DATA_DIR=/path/to/folder` in `.env`.
* **Back up:** `npm run backup` writes a safe copy to `data/backups/` (it works while Ovelle is running). Also keep `data/master.key`, or you will need to re-enter your API keys after a restore.
* **Start over:** stop Ovelle and move or delete the `data/` folder. The next start creates a new, empty one.

## Screenshots

These come from a fresh install opened with the built-in demo brand (Juniper Coffee, made up). No AI model was connected.

| | |
|---|---|
| ![First run](docs/screenshots/02-first-run.webp) First run | ![Brand X-Ray](docs/screenshots/03-brand-xray.webp) Brand X-Ray |
| ![Ideas](docs/screenshots/04-ideas.webp) Ideas | ![Create](docs/screenshots/05-create.webp) Create |
| ![My AI Team](docs/screenshots/06-team.webp) My AI Team | ![Settings](docs/screenshots/07-settings.webp) Settings |

## What is in the app

| Page | What it does |
|---|---|
| **Home** | Where you are: the next step, current work, ideas worth making and your team |
| **Brand X-Ray** | Reads your website and reports what is missing, things worth posting, hooks, concepts and a seven-day plan, quoting your site for every point. Download it as an HTML report or a PNG card |
| **Ideas** | Ideas from the X-Ray, each with where it came from (your site, a gap, or a suggestion) |
| **Create** | Short videos from research or your own idea: three scripts written and compared, then a plan and cost for you to approve |
| **Campaigns** | A week of posts approved as one plan |
| **Growth & Learnings** | Measured results from accounts you connect, fed back into future ideas |
| **My AI Team** | A 3D office where Mira (creative lead), Noah (research), Ava (critic) and Leo (production) work. What they do on screen comes only from real backend events: if nothing is running, they are idle |
| **Settings** | AI model, your brand, spending caps, backups, your data and help |
| **Show all tools** | Approvals, library, drafts, reports, research, competitors, audience, signals, knowledge graph, providers, traces, memory, activity and more |

The team is fixed: you choose the AI models, not the roles. Anything paid or public waits for your approval, and the backend enforces it.

## Creative studio (Studio → Projects)

1. **Brief.** Choose a platform and placement (Instagram 1080×1350 / 1080×1080 / 1080×1920, LinkedIn 1200×627 / 1200×1200 / 1080×1350, TikTok, YouTube Shorts), the deliverables (image, carousel, video, voice-over) and, for timed work, a duration.
2. **Evidence.** Noah assembles the evidence pack. Each item keeps its source and date:
   * grounded facts;
   * dated trends with links;
   * comment themes, plus mined audience pains, questions and objections;
   * competitors;
   * your own learnings.

   No model call is made here, gaps are listed, and instruction-like text is withheld.
3. **Ideas.** The idea stage has four steps:
   * **Wide pass:** Mira writes ~20 rough ideas on a cheap model.
   * **Rule filter:** transparent rules drop repeats, restricted topics, copies of your creative references and ideas you turned down before.
   * **Judge:** Ava scores the survivors on a rubric.
   * **Development:** only the top 3 (distinct archetypes) are developed, each with 10 candidate hooks; the best hook is kept.

   Scores combine evidence, novelty, brand fit, format fit, safety, **your own post history** and **your feedback** (60 %) with the judge (40 %). They are ranking aids, not reach predictions.
4. **Script and critique.** Mira writes beats timed to the duration (±10 % at a natural speaking pace), in the voice learned from your real posts, and Ava reviews.
   * **Rule checks** cover timing, caption limits, restricted terms, unsupported numbers, platform policy, and **health, money or comparison claims without evidence**. Those claims block production.
   * **Iterations:** at most 3, each recording why it ran.
5. **Your approval.** The card shows, per deliverable, the source and the estimated cost:
   * your own asset (free);
   * a paid provider;
   * local assembly or a resize (free);
   * "skipped: missing KEY".

   It also shows the project's spend against its cap, blocked claims and open issues. You can approve, request changes, switch concept, reject, or **edit in plain words** (only the parts you mention change).
6. **Production and QA.** Production runs in this order:
   * Rights-confirmed brand assets are used first.
   * Paid slots are generated once (idempotent), with reference images for a consistent look.
   * A vision model checks each image or video, and only failed slots are re-generated.
   * Clips, voice-over, music (rights confirmed) and burned-in captions are assembled with FFmpeg at the exact size, then resized to any extra placements.

   Budget caps pause the project and ask before crossing. The report lists assets, vision results, spend, claims, policy findings and the AI-content disclosure.
7. **Publish and learn.** A finished project becomes a draft. Scheduling it needs its own approval. Results are collected 1, 3 and 7 days after posting and feed future scoring.

**Also new:**
* **Weekly plan:** a week of posts approved in one go.
* **Brand taste:** feedback, references, learned voice, history and media rights.
* **Signals:** trend and competitor watches, comment mining and search by meaning.
* **Prompt lab:** A/B test prompt variants on fixed test briefs; a winner is promoted only with your approval.

Details and what was not tested: [`docs/AI_ROADMAP.md`](docs/AI_ROADMAP.md).

Per-job default models (research, ideation, scripting, critique, strategy, chat, vision QA — each can be **Auto**), preferred media providers, the response cache, monthly and per-project budget caps and local Ollama detection are on **Settings → Providers**, along with gateway health (circuit breakers, queues, retry budget) and recent calls with request IDs.

## How it works

```
Owner objective ─► Mira plans (JSON DAG, validated + auto-repaired) ─► tasks with dependencies
   │                                                                         │
   │   ┌───────────── parallel where independent ─────────────┐              │
   │   ▼                       ▼                       ▼      ▼              │
   │ Noah (tools)           Mira (ideas, drafts)                            │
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

Ovelle includes a brand-intelligence platform built on the same office, agents, approvals and traces:

- **Research Center** — a 15-stage, resumable research run per brand (website, products, market, competitors, social presence, content, comments, audience, trends, knowledge graph, opportunities, synthesis) with a coverage report that says exactly what was *not* analysed and why.
- **Evidence first** — every fact is a verbatim quote from a stored source; statements are labelled *stated*, *observed*, *interpretation*, *hypothesis* or *prediction*. Ungrounded model output is discarded.
- **Knowledge Graph** — evidenced relationships with confidence, method and correction history; interactive explorer with search, neighbourhoods, paths and export.
- **Social** — authorized accounts via Zernio (or CSV import), content library, FFmpeg video analysis, aggregate PII-redacted comment intelligence, audience and competitor intelligence.
- **Campaigns** — Campaign Studio with an explainable 100-point opportunity score (adjustable weights), production with Ava's QA, an approval-gated publishing calendar, and a performance/learning loop.
- **Reports** — frozen, print-to-PDF reports with methodology, coverage, limitations and sources; CSV exports.

It works with **no paid API configured** (deterministic extraction, labelled templates, direct website fetching, CSV import). Optional: a model (Claude, OpenAI, Gemini, Ollama…), Firecrawl, Zernio, ffmpeg, a local whisper engine. Monthly hard limits for metered services live under **Settings → Budgets**. See `IMPLEMENTATION_STATUS.md` for exactly what is tested and what has not been run against live services.

## Interface

A single design system covers every page (see `IMPLEMENTATION_STATUS.md` §7); screenshots are in `docs/screenshots/`. The public landing page lives at `apps/web/public/site/index.html` (served at `/site/`) and uses the same light design tokens as the app.

## Deployment

**Landing page on Vercel (no server).** Import the repo into Vercel and leave `OVELLE_BACKEND_URL` unset. `scripts/vercel-build.mjs` then publishes only the landing page and `/get`, a page with the commands to run Ovelle locally. Every "Open Ovelle" button becomes "Get Ovelle", and `/login`, `/waitlist` and `/admin` lead to `/get`. Set `OVELLE_REPO` (owner/name) or `OVELLE_BRANCH` to change what `/get` tells people to clone.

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
* API keys: encrypted at rest (AES-256-GCM; key in `data/master.key` mode 0600 or `OVELLE_MASTER_KEY`), **never returned by any API** (only `••••last4`), never sent to the browser, redacted from logs/errors/events. Keys can come from env vars instead. You can delete a stored key at any time.
* `fetch_url` is SSRF-hardened: http(s) only; private/loopback/link-local targets are blocked at **connect time** (so DNS rebinding can't bypass it) and on every redirect; size/time limits.
* Workspace file tools are jailed to `data/workspace` (no `..`, absolute paths or symlink escapes). **No arbitrary shell execution exists.**
* Tool arguments are schema-validated; every tool call is recorded (`tool_executions`) and audited.

## Testing

```bash
npm test                 # about 490 tests, mock model and local fake servers: no API credits used
npm run typecheck        # shared + runtime + web
npm run test:integration # real-provider tests (skipped unless you opt in, spends YOUR credits):
OVELLE_IT_PROVIDER=groq OVELLE_IT_MODEL=<model-id> OVELLE_IT_API_KEY=<your key> npm run test:integration
```

The mock-model suite covers: the full end-to-end scenario (plan → parallel research → review finds an issue → revision → re-review → approval-gated email → delivery), dependencies, parallel vs sequential execution, communication & loop limits, **harness: traces, pinned sessions, context budgeting & compaction, grounding rules, policy/grants/credential proxy, kill switch, replay without side effects, evaluation reproducibility, regression detection, improvement approval & rollback**, agent creation/assignment, per-agent models, API failures, rate limiting, retry/backoff, model fallback, context overflow, malformed output, reassignment, escalation, budgets, pause/resume/stop, **restart recovery** (resume from checkpoint, pending approvals survive), approval enforcement, tool permissions, SSRF/path sandboxing, secrets handling, memory retrieval, provider adapters against a fake HTTP server, HTTP API and SSE replay.

`apps/runtime/tests/uiHarness.ts` boots the real runtime with a scripted mock model so you can see the UI work without credits: `cd apps/runtime && npx tsx tests/uiHarness.ts` → <http://127.0.0.1:4777> (test mode is labelled in the UI; the mock model is never offered in the product).

## Backup & restore

```bash
npm run backup                              # consistent snapshot → data/backups/ovelle-<time>.db (safe while running)
npm run restore -- data/backups/ovelle-….db  # stop Ovelle first; current DB is kept as *.before-restore-*
```
Also back up `data/master.key` (or remember `OVELLE_MASTER_KEY`), otherwise stored API keys can't be decrypted (just re-enter them). Workspace files/deliverable exports are in `data/workspace/`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "No AI model is configured" | Ovelle still works with its built-in rules. For written ideas, install Ollama, or add a key in **Settings → AI**. Ovelle never fakes AI output. |
| Provider test fails with `auth` / `rate_limit` / `bad_request` | Wrong/expired key, free-tier limit reached, or wrong model id. The error text from the provider is shown (keys redacted). |
| Agents keep failing with `invalid_json` | The chosen model is too weak at following a strict JSON protocol; pick a stronger one (or set it as that agent's model). |
| Web search returns rate-limit errors | DuckDuckGo throttles automated clients. Add a Brave/Tavily key in **Show all tools → Providers** tab, or choose SearXNG (Settings → Tools). |
| Approved email fails "SMTP is not configured" | Set `SMTP_*` in `.env` and restart. Drafts work without SMTP; nothing is ever sent without approval. |
| Blank/slow 3D view | Turn off **Effects** in the office's camera bar, enable hardware acceleration, or close other GPU-heavy tabs. Rendering pauses automatically when the tab is hidden. |
| Port in use | Set `OVELLE_PORT`. |
| `better-sqlite3` fails to install | Needs a prebuilt binary or a C++ toolchain; use a supported Node LTS. |

## Known limitations

See [`IMPLEMENTATION_STATUS.md`](IMPLEMENTATION_STATUS.md) and [`docs/AUDIT.md`](docs/AUDIT.md#known-limitations-and-what-was-not-verified). Notably:

* Real model providers, the live OpenAI / Imagen / Veo / TTS / ElevenLabs media APIs, live web search and SMTP were not exercised in the build environment. They are covered by request-shape tests against local fake servers and an opt-in integration test.
* Higgsfield video runs on your Higgsfield subscription (local app only): press **Connect Higgsfield** and approve in your browser, with no terminal needed. Tested with Higgsfield's real program up to the sign-in page and with a stand-in after that, never against a real Higgsfield account.
* Circuit-breaker state is in memory and resets on restart.
* Videos longer than one provider clip are stitched from up to 4 clips with FFmpeg; the stitching is tested with local test media only, never with real Veo output.
* Vision QA, reference-image generation and remote embeddings were never called against live APIs (see `docs/AI_ROADMAP.md`).

## License

MIT.

## Credits (3D assets)
Characters and animations: [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox) (© 2020 Microsoft, MIT). “Glam Velvet Sofa” and “Diffuse Transmission Plant” (by Eric Chadwick) from the [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets), CC BY 4.0. “Sheen Chair” (Khronos) and the Kenney City Kit, CC0. Everything else in the office is modelled procedurally in this repo. Details and hashes: `apps/web/public/assets/LICENSES.md`.
