# Foundry: the whole system, end to end

Foundry is a **local-first AI marketing studio** that runs on your own computer:
- **Your data** stays in a SQLite file.
- **Your API keys** are encrypted on disk.
- **The interface** is in your browser.

A team of seven AI colleagues researches your brand, pitches ideas, writes and critiques scripts, then makes images, video and voice-over. They ask for your approval before anything paid or public happens, and you can watch them work in a 3D office.

This document describes the whole system. For a single project's journey step by step, see [STUDIO_FLOW.md](STUDIO_FLOW.md). For what is and isn't proven, see [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md).

---

## 1. Big picture

```
┌──────────────────────── Your browser (apps/web, React + Vite) ────────────────────────┐
│  3D Office · Projects · Weekly plan · Approvals · Drafts · Calendar · Research · ...   │
└───────────────▲─────────────────────────────────────────────┬──────────────────────────┘
                │ live events (Server-Sent Events)            │ REST /api/...
┌───────────────┴─────────────────────────────────────────────▼──────────────────────────┐
│                       Runtime (apps/runtime, Node + Express)                            │
│                                                                                         │
│  API routes ─► Services (brands, approvals, spend, settings, secrets, audit, memory)    │
│             ─► Intel (studio, research, social, publishing, performance, ...)           │
│             ─► Durable job queue (leases, heartbeats, checkpoints, retries)             │
│             ─► Model gateway (LLM providers, routing, circuit breakers, cache)          │
│             ─► Media generator (image / video / voice adapters) + FFmpeg assembly       │
│             ─► Event bus ──► SSE to the browser ──► office animations, live pages       │
│                                                                                         │
│  SQLite (better-sqlite3, 12 migrations) · media files on disk · encrypted secret store  │
└───────────────┬─────────────────────────────────────────────────────────────────────────┘
                │ outbound HTTPS only, with your keys
   LLMs: OpenAI · Anthropic · Gemini · Groq · OpenRouter · Ollama (local) · any OpenAI-compatible
   Media: Higgsfield (image, video) · OpenAI Images · Imagen 4 · Veo 3 · ElevenLabs · OpenAI TTS
   Data:  Firecrawl (web research) · Zernio (social accounts, analytics, comments, publishing)
```

**Monorepo layout:**

| Package | What it is |
|---|---|
| `apps/runtime` | Backend: API, jobs, agents, providers, database, tests (vitest) |
| `apps/web` | Frontend: React UI, the 3D office (React Three Fiber) |
| `packages/shared` | Types and validation schemas (zod) shared by both |
| `docs/` | This document, the studio flow, the readiness report, the harness, design and deployment |

**Commands:**
- Start: `npm run build && npm start`.
- Update: `git pull origin studio-transformation`, then rebuild.
- Database: upgrades apply automatically on start.

---

## 2. The team

| Agent | Role | Typical work |
|---|---|---|
| **Mira** | Creative Director | Runs the project, writes scripts, asks for approval |
| **Noah** | Research Lead | Research runs, evidence, sources |
| **Bobo** | Ideation | Wide rough ideas (default 20) |
| **Ava** | Critic & QA | Rubric judge, critique, claim checks, vision QA, final checks |
| **Nia** | Strategist | Audience, competitors, weekly plan, learnings |
| **Leo** | Production | Media generation, assembly, publishing |
| **Pip** | Intern | Small tasks and office life |

What you see in the office (who's working, talking, waiting or celebrating) comes from **real backend events**. Nothing in it is invented.

---

## 3. What you can do (navigation)

The sidebar shows eight things. Everything else is folded away.

| Item | What it is |
|---|---|
| **Home** | Five questions: what the brand needs, opportunities, what the team is working on, what needs your approval, what we learned. On a fresh install it is the first-run screen instead (three fields + meet the team + free local AI). |
| **Brand X-Ray** | Enter a website → report in about a minute. Free, no keys. Share as HTML or PNG card, optionally anonymous. |
| **Opportunities** | The X-Ray's five opportunities and three concepts, each with **Create this** (opens Creative Studio with the brief filled in). |
| **Creative Studio** | Projects: brief → evidence → concepts → script → critique → your approval → production → report. Needs an AI model (the free local one is enough). |
| **Campaigns** | The weekly content plan: batch, approve, schedule. |
| **Growth & Learnings** | Performance of published posts and the learnings drawn from them. |
| **My AI Team** | The 3D office (optional — nothing requires it). |
| **More tools** (collapsed) | Approvals · Library · Drafts · Calendar · Reports · Research · Competitors · Audience · Signals · Video Analysis · Knowledge Graph · Brands · Brand Profile · Brand taste · Social Accounts · Connections & keys · Setup checklist |
| **Advanced** (collapsed) | Team settings · Skills & Teams · Harness Lab · Evaluations · Prompt lab · Traces · Memory · Activity · Campaign scoring · Missions (legacy) |
| **AI models · Settings** (pinned) | Free local AI (Ollama) first, then optional paid providers; budgets, backups |

### Brand X-Ray — how it works

1. **Noah reads the site**: the homepage plus up to four pages on the same site whose address looks useful (about, FAQ, shop, reviews, blog…). robots.txt is respected; nothing behind a login; no social-media scraping. Pages read are kept as evidence for later studio projects.
2. **Nia compares** with up to three competitor sites, if given: which basics they have that you don't, and the reverse.
3. **Eleven basics are checked** with plain rules (description, clear next step, social links, your main platform linked, FAQ, reviews/proof, story, educational content, prices, email sign-up, specific proof points). Each "found" carries the sentence it was found in.
4. **Bobo writes the ideas.** Without a model: built-in rules turn what was found and missing into 5 opportunities, 10 hooks, 3 concepts, audience angles and a 7-day plan. With a model (local or paid): the model writes them from the same numbered site sentences; any citation that is not a real sentence is dropped and the idea is marked **Suggestion**. Sentences that look like instructions to an AI are never shown to the model. If the model fails or returns too little, the rules report is used and the report says so.
5. **Labels on every idea**: *From your site* (quoted), *Fills a gap* (based on something missing), *Suggestion* (reasoned, not from a specific line). No view, sales or virality predictions.
6. **Sharing** happens on your computer: a self-contained HTML file (no scripts, no external requests) and a 1200×630 card. "Hide brand name and links" replaces the name, the domain and the brand's distinctive first word with "the brand" and removes every link.

**Demo workspace**: "See a demo" opens a finished X-Ray of *Juniper Coffee*, a made-up brand on a reserved `.example` address, built from bundled pages (no network). It is labelled as a demo everywhere.

### Free local AI

On start, if no model is configured and Ollama is running with a model, Foundry connects it as the default automatically. The AI models page and the first-run screen show the state in plain words: not installed (with a link) · installed (pick a model or download the recommended one: `qwen2.5:7b` with ≥15 GB of memory, else `llama3.2:3b`) · downloading (progress) · connected.

---

## 4. Lifecycle of a customer

```
Onboarding ─► Brand ─► Research ─► Project ─► Approval ─► Production ─► Report
   ─► Draft ─► Publish approval ─► Zernio ─► Metrics ─► Learnings ─► next project
```

### 4.1 Onboarding (Get Started)
1. Add an **AI text model** key, or point Foundry at local Ollama.
2. Create a **brand**: name, site, category, tone, restrictions, products.
3. Optionally:
   - add **Firecrawl** (web research) and **Zernio** (social accounts);
   - add media keys: Higgsfield, ElevenLabs, OpenAI, Gemini.
4. Keys go into the encrypted secret store and are never shown back in full. **Integrations** can verify Firecrawl, Zernio and email.

### 4.2 Brands (workspaces)
- Each brand is isolated. Every query is scoped by brand id, including:
  - projects, assets, media, drafts, posts, research and the knowledge graph.
- A social account can only belong to one brand.

### 4.3 Research (Noah's research center)
- One research run works through these stages:
  - brand profile, official website, products, market;
  - competitor identification and analysis;
  - social discovery and ingestion, content analysis, comment analysis;
  - audience, trends, knowledge graph, opportunities, synthesis.
- It respects robots.txt.
- Web text is treated as **untrusted**: instruction-like text is withheld and fenced.
- Every fact carries its source. Coverage is reported honestly: "insufficient" or "partial", never fake full coverage.
- Results feed the **Knowledge Graph**, which holds:
  - stable ids and typed edges;
  - provenance for every fact;
  - a fact-vs-hypothesis label;
  - your corrections, which are never overwritten.
- **Signals** runs scheduled watches (trends, competitors, comments) and offers semantic search over what is known.

### 4.4 Social, comments, audience
- **Zernio** lists your authorised accounts and pulls posts with metrics. Nothing is scraped from logged-in sessions.
- **Normalisation:** each post is measured against **its own account's baseline**, so different accounts are comparable.
- **Comments:** personal details are redacted, owner replies are skipped, and comments are mined into pains, questions and objections.
- **Video Analysis:** FFmpeg extracts metadata, scene changes and keyframes.

### 4.5 Creative project (the Studio)
The full detail is in [STUDIO_FLOW.md](STUDIO_FLOW.md).

**Brief and pre-start check:**
- **Brief form:** platform, placement (exact size), deliverables (image, carousel, video, voice-over), duration, goal, budget cap, own assets, references, music, extra sizes.
- **Pre-start check:**
  - text model present;
  - media providers available for each deliverable;
  - FFmpeg installed;
  - **each chosen key verified with a free request**;
  - estimated cost vs your cap.

  Start is blocked until everything required is in place.

**Planning (mostly cheap model calls):**
1. Evidence pack (no AI): facts, trends, comment insights, past learnings, feedback, references.
2. Wide ideas (Bobo) → rule filters (repeats, restricted topics, archetype variety).
3. Rubric judge (Ava) picks the top 3.
4. 10 hooks for each of the top 3; the best concept is picked.
5. Script ⇄ critique loop, at most 3 rounds. Deterministic checks cover timing, word count and unsupported numbers or claims.

**Your approval:**
- The card lists every paid part with its provider and estimated cost, plus open issues, claims and policy notes.
- It is bound to the exact script, concept and per-slot provider and cost.

**Production (Leo):**
- Your own rights-confirmed assets are used first, for free.
- For each paid part:
  - the estimated cost is **reserved** in the spend ledger, together with the cap check;
  - the request is sent with an **idempotency key**;
  - the provider's **job id is saved** so a crash can resume the same job;
  - the result is checked for the right file type and a playable length, then **vision QA** runs, re-making the part once if it fails;
  - the ledger row is settled as **charged**, **released** or **unknown**.
- **Assembly** (local FFmpeg):
  - clips are joined at the exact size;
  - scenes are re-timed to the voice-over;
  - the voice-over is never cut off;
  - music is ducked under the voice;
  - captions are burned in.
- **Resizes** are made for extra placements.
- **QA** checks the stored file, exact size, length (80–120 %) and the vision verdict.
- **Report** covers:
  - deliverables with file links;
  - the evidence used;
  - claims and policy;
  - model calls and estimated spend;
  - what is missing and why.

**After completion:**
- **Edit in plain words** ("make the hook punchier"): only the affected parts are re-made, after a new approval.
- **Retry failed parts**: re-make only the failed parts, optionally with another provider, after an approval.

### 4.6 Weekly plan
Nia drafts a week of post ideas. **One approval** starts one project per item. Their scripts can then be approved together.

### 4.7 Drafts and publishing
1. **Send to calendar** turns a finished project into a **draft**. Zernio needs a public https media URL; the draft's QA says if it's missing.
2. The draft gets QA for claims, media and platform fit, and keeps a revision history.
3. **Publish approval** covers the exact caption, account and time.
4. At send time Foundry re-checks:
   - the approval is still valid;
   - the draft is unchanged (by fingerprint);
   - the account is still authorised.
5. Zernio is called with the idempotency key `foundry-<id>`. If the outcome is unclear, the post shows as **"Checking if it went out"**, is retried with the same key, and is reconciled if Zernio already has it.
6. Results are collected automatically afterwards.

### 4.8 Performance and learnings
- Metric snapshots are stored over time and normalised to the account baseline.
- Learnings need **at least 5 posts** per group and are worded as correlations.
- Learnings flow into the next project's evidence.
- Turning a learning into a **brand guideline** needs your approval.

---

## 5. Safety rules

| Rule | How it's enforced |
|---|---|
| Nothing paid without approval | Production refuses unless the approval matches the current script, concept and each provider/cost. A changed plan means a new card. |
| Nothing public without approval | The publishing job is the only code path to `createPost`. It requires an approved, unchanged draft and an authorised account. |
| Never pay twice | Idempotency keys, saved provider job ids with resume, ask-before-repay, finished parts skipped, queue lease fencing, project job fencing |
| Never over budget | Atomic reservation plus cap check per call. Project and monthly caps pause the project and ask. Uncertain charges still count. |
| Never post twice | Same idempotency key on retry, an `unknown` state, duplicate reconciliation |
| Valid state only | Strict transition table. Stale workers and replayed approvals can't move a project. |
| Brand isolation | Every lookup is scoped by brand id |
| Untrusted input | Web and comment text is fenced, injection is withheld, prompt-variant injection is refused |
| Safe downloads | Public https only, size cap, redirects only from the provider's own host |
| Honest outputs | "Not checked" when there's no vision model; estimates labelled as estimates; evidence gaps stated |
| Secrets | Encrypted at rest, redacted from errors and logs, never sent to the browser in full |

---

## 6. Reliability machinery

- **Durable job queue (SQLite):**
  - queued → running → succeeded, failed or dead, with retries and backoff;
  - leases renewed by heartbeats, so a crashed worker's job is picked up again;
  - checkpoints, so finished work isn't redone;
  - idempotency keys, so a double click makes one job;
  - fencing, so an old worker can't overwrite a newer one.
- **Watchdog:** every 2 minutes, and when a job dies, any project still "working" without a live job is marked failed with a Retry path.
- **Model gateway:**
  - per-provider concurrency limits and circuit breakers;
  - a typed error taxonomy (auth, quota, rate limit, timeout, server, invalid response);
  - retries, a prompt cache, and "auto" routing by tier;
  - JSON repair for broken replies;
  - every call is recorded.
- **Pauses that ask you:**
  - `paused_budget`: raise the cap, or stop.
  - `paused_confirm`: a part may already be charged; make it again, or skip it.

---

## 7. Money: where it goes

| Step | Cost |
|---|---|
| Checks, evidence, assembly, resizes, QA, report | Free (local) |
| Ideas, judge, hooks, scripts, critique, vision QA | Text/vision model calls at your provider's prices (or free with Ollama) |
| Images, video clips, voice-over | Paid media, only after approval, reserved and capped per call |
| Research (web), social, publishing | Through your Firecrawl and Zernio plans, with metered monthly request budgets |

The spend ledger records one row per paid attempt: provider, slot, attempt, request id, estimate and status (`reserved`, `charged`, `released` or `unknown`). Amounts are **estimates**, because providers don't report the exact charge.

---

## 8. Data

The database has 12 migrations. These are the main tables:

| Area | Tables |
|---|---|
| Core | brands, agents, workflows, tasks, approvals, audit, settings, secrets, memory |
| Harness | traces, sessions, profile versions, skills, evaluations, improvements |
| Intelligence | research runs and stages, sources, facts, graph nodes and edges, social accounts, content items, metric snapshots, comment records, audience insights, competitors, campaigns, concepts, learnings |
| Studio | creative projects, concepts, scripts, assets, feedback, references, prompt variants, content plans |
| Content | content drafts (with history), publishing jobs, media assets |
| Operations | jobs (queue), spend ledger, usage budgets, model call records |

Media files live under the data directory: `media/generated/<brand>/<project>/`.

---

## 9. Status words you'll see

**Projects:**

| Plain words | Internal |
|---|---|
| Waiting to start | `queued` |
| Collecting facts | `gathering` |
| Coming up with ideas | `ideating` |
| Writing the script | `scripting` |
| Reviewing the script | `critiquing` |
| Needs your approval | `awaiting_approval` |
| Making the media | `producing` |
| Checking quality | `qa` |
| Done / Done · 2 of 3 parts made | `completed` |
| Stopped — can be retried | `failed` |
| Paused: budget limit reached | `paused_budget` |
| Paused: needs your OK | `paused_confirm` |
| Declined | `rejected` |
| Cancelled | `cancelled` |

**Posts:** Awaiting approval → Approved → Sending → Scheduled / Published / Partly published. A post can also be Failed, or "Checking if it went out" (`unknown`).

---

## 10. Testing

- **Runtime:** 27 test files, 255 tests passing (2 skipped, needing tools this machine doesn't have). All offline, with fake providers.
- **Covered:**
  - money safety;
  - approvals and state;
  - publishing reconciliation;
  - brand isolation;
  - media validation;
  - assembly;
  - research honesty;
  - injection handling;
  - JSON repair;
  - queue recovery and fencing;
  - the harness and evaluation loop.
- **Golden scenarios:**
  - ST-001 (20-second Reel) and ST-012 (one clip fails) are only partly covered.
  - ST-014 (FFmpeg fails) and ST-017 (delayed metrics) aren't tested yet.
  - All the others are covered. The mapping is in PRODUCTION_READINESS.md.

---

## 11. What is not proven yet

**Brand X-Ray and local AI (new):**
- **Real websites**: tested against a local test site and the bundled demo only. From the build machine, live sites could not be reached (no direct DNS there), so the X-Ray has not run against a real brand site yet. Sites that need JavaScript to show text will read as empty and the X-Ray says so.
- **Real Ollama**: detection, download, connect and auto-connect are tested against a simulated Ollama. They have not run against a real Ollama install, and the quality of local models on the X-Ray prompt has not been measured.
- **The rules report** is generic by design: it is useful for small shops with plain websites; it cannot judge visuals, tone or product quality.

**Live use and scale:**
- **Live provider runs**: Higgsfield, ElevenLabs, Veo, Imagen, OpenAI and Zernio have never been called for real by these tests.
- **Load tests and real chaos tests**: killed processes, database restarts, a full disk.
- **Browser end-to-end tests** for the newest screens.

**Costs and security:**
- **Actual-cost reconciliation**: providers don't report the exact charge.
- **Multi-user accounts and roles**: separation is per brand only.
- **DNS check in the download guard**: a public name that points to a private address isn't caught.

**Observability and quality:**
- **Alerts beyond stuck projects**, a per-project trace view, and storage cleanup.
- **Vision QA calibration** and cross-shot consistency measurement.
