# Foundry — audit, decisions, and status

## 1. Audit of the "existing project"

The brief describes an existing *Foundry Social* app (Node/TypeScript/React/SQLite, runtime on `127.0.0.1:4777`, agents Mira/Noah/Bobo/Ava/Nia/Leo, LangGraph-style workflows, handoffs, validation, repair rounds, memory, model selection, monitoring).

**It was not available to the build session.** The working directory was empty; the GitHub account's repositories contain no repo with that name. The closest candidate, `khushali6/CoFoundry`, was inspected (shallow clone) and is **not** that project: it is a plain-JavaScript startup-scraping tool built on TinyFish (`agents.js`, `pipeline.js`, `db.js`, `outreach.js`, a Vite UI) — no TypeScript, no Mira/Noah/Bobo/Ava/Nia/Leo, no port 4777, no LangGraph. A repo-wide search for those names returned nothing.

Consequently there was no code to preserve, verify or refactor, and **Foundry was built fresh** in this repository. The agent roster, the 4777 default port, the SQLite choice and the validation/repair/handoff/memory/monitoring feature set were reproduced from the brief. `CoFoundry` was left untouched. *If the real Foundry Social code exists elsewhere, the reusable pieces (prompts, agent personalities, any LangGraph graphs) should be ported into `apps/runtime/src/agents/defaults.ts` and `orchestration/`; nothing here conflicts with that.*

Because there was no LangGraph code to keep, a small purpose-built DAG engine was written instead of adding a competing framework (see decisions).

## 2. Architecture decisions

| Decision | Why |
|---|---|
| npm-workspaces monorepo: `apps/runtime`, `apps/web`, `packages/shared` | Typed contracts shared by both sides; the suggested finer-grained packages (agent-core, orchestration, …) are folders inside `runtime/src` — same separation, less ceremony for a local app. |
| Express 5 + SSE (not WebSockets) | One-directional event push is all the UI needs; SSE reconnects natively and resumes via `Last-Event-ID`, backed by the persisted `execution_events` table. |
| `better-sqlite3` + FTS5, append-only migrations | Free, local, fast, transactional; FTS5 gives relevance retrieval without an embedding service. Storage is behind service classes so another DB can be swapped in later. |
| Custom DAG engine instead of LangGraph | No existing LangGraph code to preserve; the engine needs first-class persistence, per-agent concurrency, review loops, pause/stop, restart recovery and escalation, all of which are straightforward over SQLite rows. |
| Provider-agnostic JSON action protocol (no native function-calling) | Works identically across OpenAI-compatible, Gemini, Anthropic and small local models; malformed output is handled by the repair loop. |
| Procedural low-poly characters + procedural animation | No downloaded assets, no licensing, no network fetches, every state in the spec has a distinct motion. Trade-off: less detailed than rigged GLB characters (see limitations). |
| DOM labels (`drei <Html>`) for names/captions/bubbles | Constant on-screen size → always readable at any zoom. |
| Plans/graphs are model-generated and **validated** | Unknown agents, cycles, missing review targets, oversize plans are rejected and sent back for repair; a deliver step is auto-appended if omitted. |

## 3. Definition-of-done status

Legend: ✅ implemented and verified by automated tests and/or screenshots in the build environment · ⚠️ implemented, not verifiable here (explained).

| Item | Status |
|---|---|
| 3D office loads and is interactive | ✅ screenshots (headless Chromium/SwiftShader); orbit/zoom/pan/focus/reset |
| All six characters visible, readable name + live caption, distinct animations/identities | ✅ screenshots; animations are code-driven per status (not frame-by-frame inspected) |
| Characters respond to real backend events | ✅ test `presence.test.ts` + screenshots with live workflow; no events ⇒ no status changes (tested) |
| Submit objective; Mira plans for real; agents execute; communicate; share context; review & correct | ✅ `e2e.test.ts`, `orchestration.test.ts` |
| Real AI providers via user keys; different models per agent | ⚠️ adapters verified against fake HTTP servers (auth, usage, errors, model listing); real calls need your key — run `npm run test:integration` |
| Tools via permission-controlled backend | ✅ `security.test.ts` |
| Failures detected/recorded; retry & recovery; human approvals enforced | ✅ `reliability.test.ts`, `security.test.ts` |
| Memory persists across sessions; activity/history persist; pause/resume/stop; restart recovery | ✅ |
| No decorative buttons | ✅ every control was driven by a real click in the UI walkthrough (profile, chat, approve, graph, tabs, wizard, reset view); known gaps listed below |
| Mock-model + end-to-end tests pass | ✅ 66 tests |
| Setup documentation | ✅ README, `.env.example` |

## Known limitations and what was not verified

* **No real AI provider, live web search, or SMTP was exercised** (no credentials/egress in the build environment). Adapters are tested against local fake servers that mimic the documented request/response shapes; the DuckDuckGo parser is tested on a fixture of its markup; email sending is tested through an injected mailer. First contact with a real provider may expose provider-specific quirks — the gated integration test is the way to find out.
* **GPU/performance not measured.** Rendering was verified in headless software-GL only. A low-performance mode (no shadows/bloom, DPR 1) and tab-hidden pause exist, but real-hardware frame rates are unknown.
* **Characters are procedural low-poly**, not rigged GLB models; they read as stylised figures rather than the reference image's pixel-detail. Swapping in glTF characters would only touch `office/Character.tsx`.
* **Sound** effects are synthesized WebAudio blips; they were not auditioned.
* **Single owner, no authentication**, loopback only (by design for the first local release).
* `publish_social` and `spend_money` exist as permission categories (defaults: approval / restricted) but **no tool uses them yet** — there is no social-publishing or payment connector.
* At most **8 agents** (desk slots). Mobile layouts are usable but the 3D office is desktop-first.
* **Dependency advisory:** `zod` 3.x has an advisory about memory exhaustion validating oversized constrained collections (fix is in zod 4, a breaking migration touching the tool-schema converter). Mitigated by the 1 MB request cap on a loopback-only API; tracked for follow-up.
* Cost figures are estimates computed solely from prices the user enters per model; token counts fall back to a flagged estimate when a provider reports none.
* Agent quality depends on the chosen model: small models may struggle with the strict JSON protocol (the repair loop and reassignment help, but cannot make a weak model strong).

---

# Part 2 — Agent Harness extension (status)

Built on top of the existing system without replacing it: the original 66 tests passed unchanged through the refactored loop (one scenario was updated because the stricter research harness now — correctly — rejects a revision that cites URLs it did not re-retrieve). Design and reference: [`HARNESS.md`](HARNESS.md).

| Requirement | Status |
|---|---|
| Modular, provider-independent loop (model/tool ports) | ✅ live / recorded / eval ports; tested by replay & eval running the unmodified loop |
| Durable sessions surviving restarts, no repeated side effects | ✅ pinned versions, checkpoint resume, idempotent tool reuse (tests) |
| Dynamic context with budgeting, attribution, compaction, originals preserved | ✅ (compaction is deterministic clipping, not LLM summarisation) |
| Tools via enforceable policy; lazy discovery | ✅ policy engine, grants, side-effect/idempotency metadata, `describe_tool` |
| Credential proxy; secrets out of prompts/tools/traces | ✅ in-process boundary (tested); ⚠️ not an OS-level sandbox |
| Isolated execution environments "where required" | ⚠️ partial: fixture-backed network, scratch workspace, no external effects in eval/replay; no container/VM; no code-execution tool |
| Trace Explorer, completeness, replay without side effects | ✅ |
| Evaluation Lab: deterministic + optional judge, versioned evaluator, reproducible, comparable | ✅ machinery tested with mock model; ⚠️ **no real-model results exist yet** |
| Harness profiles (Research / Coding / Content / Data) and skills | ✅ (Coding has no execution tool, so it cannot run tests) |
| Versioning of instructions, skills, profiles; rollback | ✅ tool definitions recorded as a hash; routing lives in profiles; judge criteria are part of the hashed suite rather than separately versioned |
| Improvement loop with human approval, regression eval, monitor, rollback | ✅ rule-based proposals (not model-written) |
| Security: untrusted content, memory poisoning, per-task grants, network allow-list, policy simulation, security timeline, kill switch | ✅ with the limits listed in HARNESS.md §10 |
| Adaptive model routing, cost optimiser | ❌ only static routing + escalate-after-repairs |
| Marketplace, shareable replays, spectator mode, achievements, authentication | ❌ not built |

## Part 3 — Review pass, Env tab, reference-style office

**Review sweep.** Typecheck (shared/runtime/web) clean; 119 runtime tests pass; every GET route probed (no 5xx; unknown ids → 404, missing params → 400); every UI tab opened in a real browser with no console/page errors and no 4xx/5xx from the API. Fixed: the upgrade test now expects migration 3; `SearchService`/`SmtpMailer`/`ProviderService` no longer read secrets from a frozen config, they ask `EnvService` at call time (UI value → process env → startup config).

**Env tab.** `env_values` table (migration 3, AES-256-GCM via the existing `SecretBox`), `EnvService`, `/api/env` (GET overview, PUT set, DELETE one, POST import `.env`, POST verify smtp/search). Only an allow-listed catalog of names can be written. Responses carry `source` (`ui`/`env`/`none`) and a masked hint — never a value; non-secret fields (SMTP host/port/user/TLS) echo back. Audit logs names only. Tests: `tests/env.test.ts` (encryption at rest, no value in any response/audit, delete, unknown-name/bad-input rejection, `.env` import, readiness, UI key reaching search/SMTP/provider connections).

**Office rework.** Orthographic true-isometric camera, low-DPR render + `image-rendering: pixelated` (toggle to smooth), new 15×13 loft layout in `packages/shared/src/office-world.ts` (guarded by `tests/world.test.ts`), procedural pixel-sprite characters (`office/pixelChar.ts`) with per-status frames, reference-style HUD (brand card, pill nav with More menu, mission card, agent-activity list, Run All / Pause / Stop / View Plan dock, status card). Known gaps vs. the mock-up: the scene is procedural 3D rendered pixelated rather than hand-painted art, characters have one chibi body type (hair/skin/outfit/accessories vary per agent), no walk-direction side views (front/back + mirror), and the skyline/helicopter are decorative scenery, not agent activity.

## Part 4 — Neon Future redesign
Pixel-art rendering removed (it contradicted the product brief). The office is a smooth perspective 3D scene; all pages share one design system (`docs/DESIGN.md`): tokens, local fonts, left navigation rail, illustrated empty/loading/success/failure states, dependency-free SVG charts, vector agent portraits generated from real appearance data. New pages: Agent Profiles (roster + deep-dive) and Skills & Teams (skill library, mission templates that only pre-fill the New mission box, team roster). Verified by screenshots of the office and all 13 pages with no console or API errors; 119 tests pass. Known gaps: no automated visual-regression suite; the 3D characters are procedural (rounded primitives + vector-style faces), not sculpted models; decorative scenery (skyline, helicopter, globe) is not tied to backend state.

## Part 5 — Sunset Glass retheme
Second visual reference adopted as the strict theme (see `docs/DESIGN.md`): serif display type, frosted warm glass, white primary actions, sidebar navigation, a Home built from hero + Live Activity + Current Mission / Team Performance / Approvals / Quick Actions + footer. All figures on Home come from the live API (analytics, approvals, events); nothing is mocked. Not built: the separate single-file “Nexeus” landing page from the same message (it conflicts with “use this theme end to end” for the app, and its CloudFront media could not be verified offline).

## Part 6 — 3D graphics rebuild (GLB assets, rigged characters) and reference UI

**What the renderer was before.** React Three Fiber scene built entirely from primitives: boxes/cylinders for desks and furniture, a procedurally drawn backdrop, and capsule/sphere "characters" posed by hand-written joint angles. No asset pipeline, no GLB/GLTF, no skeletal animation, no licence tracking.

**What it is now.**
* **Asset pipeline** — `apps/web/public/assets/models/**` holds 57 CC0 GLB files (Kenney Mini Characters, Furniture Kit, City Kit, Nature Kit; Quaternius animals), meshopt-compressed (2.1 MB total). `public/assets/LICENSES.md` + `manifest.json` (SHA-256, pack, source URL, licence per file) + legal texts in `licenses/`. Loaded with drei `useGLTF` (meshopt decoder), cached and cloned (`office/models.tsx`), kit materials remapped to a consistent PBR palette. The skyline loads lazily after first paint.
* **Environment** (`office/Environment.tsx`, `Desk.tsx`) — desks, chairs, monitors, keyboards, books, lamps, bookcases, speakers, TV + cabinet, sofa, lounge chair, coffee table, rugs, meeting table with six chairs, potted plants: all GLB. Glass curtain wall, railings, floor and walls remain simple geometry (they are planes). Image-based lighting from an offline `Environment` of light-formers (warm window, cool fill), planar floor reflections (`MeshReflectorMaterial`) and soft shadows in high quality; Light mode drops reflections/shadows/bloom. Monitors and the TV/task board still render live backend state.
* **Characters** (`office/Character.tsx`) — six rigged Kenney mini characters (one distinct model each), cloned with `SkeletonUtils`, driven by an `AnimationMixer` with 0.28 s cross-fades between clips (idle, walk, sprint, sit, interact, emote-no, jump), plus a smoothed procedural layer on arm/head/torso bones for typing, reading, thinking, talking, listening, waving for approval, presenting, celebrating and paused. Clip + layer are a pure function of backend status, movement and seating — nothing random. Bones are reset to their rest pose each frame before layering (fixes accumulation on bones a clip doesn't drive).
* **Layout** — six desks in two staggered rows so no worker hides another from the default camera; meeting table by the windows; lounge and presentation wall on the left. `tests/world.test.ts` guards bounds/overlaps/seating.
* **Labels** — camera-aware HTML cards (role badge · name · live caption) with a per-frame screen-space layout pass that places each card in place, beside, or above to avoid overlaps while staying next to its character; speech bubbles only for real messages.
* **UI** — Home rebuilt to the supplied reference: tagline pill, compact mission card, Live Activity (one-line summaries of real events), four bottom cards (Current Mission with illustration, Team Performance ring/metrics/sparkline, Approvals, Quick Actions), global footer. The sidebar ends above the cards on tall screens.

**Verified** by screenshots at 1672×941, 1280×800 and 390×844, with a debug-only fixture (`?debug`) pinning each agent to a status for inspection, and with a real mission run (no fixture). 119 tests pass; typecheck clean; no console/page errors.

**Known gaps.** The characters are Kenney's blocky mini style — consistent and readable, but not the high-detail stylised humans in the reference render (no free CC0 set of that quality was reachable from this environment). Typing/reading/etc. are procedural bone layers on top of the kit's clips, not authored mocap. Footer social icons from the reference are omitted (no real destinations). The reference's "2.4k TPS" and canned bubbles ("Great progress!") are not shown because there is no real data behind them.
