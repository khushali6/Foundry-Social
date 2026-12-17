# Foundry — implementation status

Legend: ✅ implemented and covered by automated tests · 🟢 implemented, verified by hand / screenshots only · 🟡 partial · ⛔ blocked here (needs credentials or network this sandbox does not have) · ⬜ not done.

“Tested” means the automated suite (`npm test`: 134 passing, 2 skipped; mock model, fake external servers, a local fixture website). **Nothing in this repository has been run against a real Claude, Firecrawl, Zernio or Ollama account** — those hosts are unreachable from the environment it was built in. Integration code follows the official SDKs' request/response shapes (see “Integrations”).

## 0. Studio transformation (branch `studio-transformation`)

Automated suite after this phase: **190 tests passing** (`npm test`), typecheck clean for shared, runtime and web. The mock model and local fake HTTP servers are used throughout. **No real model, media API, social API or SMTP server was called.**

| Area | Status | What exists / how it was verified |
|---|---|---|
| Model gateway: request dedup, per-provider + per-model concurrency, circuit breakers (provider scope for auth/quota, model scope otherwise), retry budget, error taxonomy (quota, refusal, circuit_open …), request IDs | ✅ | `tests/gateway.test.ts` (16). Breaker state is in memory. |
| Per-job default models | ✅ | Gateway maps each call's purpose to a job. The job default is tried first; agent and workspace models stay as fallbacks. Edited on Settings → Providers. |
| Gateway observability | ✅ / 🟢 | `/api/gateway/status`, `/api/gateway/calls`, breaker reset. Fixed a 500 caused by a wrong table name in the calls query (now tested). |
| Knowledge graph: canonical node IDs + aliases, typed directed relations, edge kinds (stated / fact / hypothesis), provenance (run, stage, first/last seen), stale-edge retirement, human corrections never overwritten, gap queries | ✅ | `tests/graph.test.ts`. Trends and audience nodes are created only from evidence. |
| Creative studio: brief → evidence pack → concepts (novelty, restricted topics, archetype diversity, transparent score) → selection → timed script → critique ≤ 3 iterations with reasons → approval (plan with providers, costs, missing keys) → production → QA → report | ✅ / 🟢 | `tests/studio.test.ts` (9), including double-click approve, duplicate produce job, cross-brand isolation, missing key, unusable model. Driven end to end in the UI against a local fake model (screenshots). |
| Media adapters: OpenAI gpt-image-1, Google Imagen 4, Google Veo 3 (long-running, polled), OpenAI TTS, ElevenLabs TTS; capability-based selection; ffmpeg crop to exact placement; ffprobe QA | ✅ (shape) / ⛔ (live) | `tests/media.test.ts` checks request shape against local fake servers only. **The live APIs were not called.** Higgsfield is interface-only and disabled. |
| Platform presets (IG 1080×1350 / 1080×1080 / 1080×1920, LinkedIn 1200×627 / 1200×1200 / 1080×1350, TikTok, YT Shorts) | ✅ | Exact dimensions tested, including the crop. |
| Studio UI (Projects page, New-project dialog, approval card, assets with QA, report), Providers page, simplified navigation (Studio / Content / Research / Brand + pinned Settings, legacy pages under Advanced) | 🟢 | Typechecked. Playwright sweep of every page at 1440×900 and 390×844 checked for console errors and horizontal overflow. |
| Team: Mira (Creative Lead), Noah, Ava, Leo; Bobo/Nia/Pip retired (disabled, history kept) on existing workspaces; legacy role upgrade without re-adding deleted agents | ✅ | `tests/studio.test.ts`, `tests/orchestration.test.ts`. |
| Startup office: six named zones, bean bags, ping-pong + foosball, casual Rocketbox avatars, idle agents pairing up at tables | ✅ / 🟢 | `tests/office.test.ts` (layout overlap, pairing). Visual check by screenshot. |
| Emotions from real events (failed call → frustrated, recovery → relieved, approval → happy / disappointed / focused, delivery → proud, feedback → focused), each with its cause, fading, throttled | ✅ | `tests/office.test.ts`. Reactions are deferred until the current fan-out finishes, so SSE ordering holds (caught by the existing SSE replay test). |
| Small talk: template lines between idle colleagues, rate-limited globally and per pair, never stored as work messages, silent during emergency stop, citing only real state | ✅ | `tests/office.test.ts`. |
| Migrations 7–10 (usage request ids, graph provenance, creative studio tables, evidence pack) | ✅ | `tests/upgrade.test.ts`. |

**Known gaps from this phase**
- A media slot interrupted *while* a provider call is in flight is retried on resume. If the provider had already billed, that slot can be paid twice. Finished slots are never regenerated.
- Video longer than one provider clip is not concatenated.
- Banter templates are English-only.
- Zone labels are floor lettering and are partly hidden behind desks at some camera angles.

## 1. Architecture

```
apps/web (React 18, R3F)                       apps/runtime (Node 22, Express 5, SQLite WAL + FTS5)
 ├─ 3D office (office/*) ◀── SSE events ──┐     ├─ api/          server.ts, brandRoutes, envRoutes, harnessRoutes, intelRoutes (≈200 routes)
 ├─ team pages (panels/*)                 │     ├─ orchestration/ planner, DAG engine, review loop, recovery   ┐ existing agent platform
 ├─ brand-intelligence pages (intel/*)    │     ├─ agents/ harness/ providers/ tools/ security/            ┘
 └─ store.ts (zustand)  ── REST ──▶       │     ├─ intel/        ◀── brand-intelligence platform (this phase)
                                          │     │   jobs.ts        durable job queue (leases, heartbeats, retries, dead letter, checkpoints, idempotency)
                                          │     │   budget.ts      intel settings + hard monthly limits (Firecrawl credits, Zernio requests) + usage counters
                                          │     │   connectors.ts  Firecrawl (/v2/scrape, /v2/map) with robots-respecting direct-fetch fallback; Zernio REST client
                                          │     │   evidence.ts    sources → evidence → facts, verbatim grounding, FTS5
                                          │     │   extract.ts     model extraction (quotes verified) + deterministic extractor (no model)
                                          │     │   graph.ts       knowledge graph: nodes, edges(evidence, confidence, method, status), history, FTS5, paths
                                          │     │   research.ts    15-stage research engine, coverage report, office animation from real stage events
                                          │     │   social.ts      authorized-account ingestion, content library, CSV import/export
                                          │     │   media.ts       FFmpeg/ffprobe analysis, keyframes, loudness, optional local transcription
                                          │     │   comments.ts    PII-redacted aggregate comment intelligence
                                          │     │   audience.ts    audience insights + competitor management
                                          │     │   campaigns.ts   Campaign Studio, explainable 100-point opportunity score
                                          │     │   production.ts  drafts + alternatives (Mira), QA (Ava)
                                          │     │   publishing.ts  approval-gated Zernio publishing
                                          │     │   performance.ts snapshots, per-account normalisation, learnings, guideline approvals
                                          │     │   reports.ts     frozen reports (HTML/print-to-PDF, CSV)
                                          └─────┴─ db/           migrations 1–5, event bus with replay
packages/shared — DTOs (incl. intel.ts), zod schemas, office layout, harness contracts
```

## 2. Feature status against the brand-intelligence spec

| Area | Status | Notes |
|---|---|---|
| 3D office, six agents, real-event-driven animation | ✅ / 🟢 | Rocketbox humans + mocap. Research stages, hand-offs, campaign generation, production and publishing drive presence/messages from real events (`intel/crew.ts`). Screenshot `docs/screenshots/400-office-during-research-1920.jpg` |
| Brand workspaces + isolation | ✅ | Every intel table carries `brand_id`; routes are brand-scoped; evidence from another brand can never ground a fact; a Zernio account can be linked to one brand only; brand deletion cascades and purges FTS indexes, graph history and media files (tests) |
| Onboarding | 🟢 | “Get started” checklist driven by real status (brand, model, Firecrawl, Zernio, research, competitors, campaign) |
| Provider settings: Claude, Ollama, Firecrawl, Zernio | ✅ adapters / ⛔ live | Keys encrypted (AES-256-GCM), never returned or logged, deletable; read-only “test” calls for Firecrawl/Zernio |
| Research engine (15 traceable stages) | ✅ | brand profile · official website · products & site map · market · competitor identification (needs your confirmation) · competitor analysis · social discovery · social ingestion · content & video analysis · comment intelligence · audience · trends & memes · knowledge graph · opportunities · synthesis. Statuses completed / running / blocked / needs input / failed / skipped-with-reason; pause, resume, cancel, re-run a stage; one trace span per stage; resumes after restart from the job checkpoint |
| Coverage report | ✅ | stage outcomes, sources by kind/route, grounded vs discarded facts, social coverage, “not analysed — and why”, limitations, score |
| Evidence & grounding | ✅ | A fact is kept only if its excerpt appears verbatim in the stored source text. Model output with fabricated quotes is recorded as ungrounded and excluded (test). Claim types: stated / observed / interpretation / hypothesis / prediction, shown everywhere |
| Golden research benchmark | ✅ | `tests/intel.test.ts`: fixture website + competitor site + market/trend pages; asserts 7 golden facts are found (recall), every observed fact re-grounds against its source (precision), robots.txt-disallowed page is never requested, prompt-injection text is not promoted, social profiles are listed but not analysed, KG paths |
| Social ingestion (Zernio) + content library | ✅ (fake server) / ⛔ live | accounts, paginated post analytics, comments; checkpointed sync job; library with filters, sort, pagination, cards/table, CSV export; **CSV import** for a no-API path |
| Video processing | ✅ | ffprobe metadata, scene detection, up to 12 keyframes, loudness/silence; tested on a generated video |
| Local transcription | 🟡 | whisper.cpp (`whisper-cli` + `WHISPER_MODEL`) or `whisper` CLI if installed; otherwise “skipped” with the reason. No engine is installed in this environment, so the transcription path itself is untested |
| Comment intelligence | ✅ | dedupe, owner replies skipped, PII redaction, per-brand salted author hashes, language, lexicon sentiment, questions, objections, themes; aggregate only |
| Audience intelligence | ✅ | stated audience + observed insights with sample sizes; interpretations/hypotheses labelled |
| Competitor intelligence | ✅ | user-added (confirmed) vs research-suggested (needs confirmation, must be named in cited evidence) |
| Knowledge graph + UI | ✅ / 🟢 | nodes/edges with evidence, confidence, method, status, history, corrections; FTS search; neighbourhood; shortest path; JSON/CSV export; interactive SVG page (zoom, pan, drag, filter, search, expand, path, evidence, correct/reject) |
| Campaign Studio | ✅ | ≥3 distinct concepts (model, or transparent templates without one); 7-component score (brand fit 20, audience 20, evidence 20, cultural 15, distinctiveness 10, feasibility 10, safety 5), adjustable weights summing to 100, per-component explanations and signals, confidence + coverage, caveat; human concept approval required before production |
| Content production + QA | ✅ | Mira drafts per platform plus an alternative, Ava QA: length/hashtag limits per platform, restrictions, unsubstantiated claims vs grounded evidence, virality promises, competitor mentions, alt text, media present, guideline conflicts |
| Calendar & publishing | ✅ (fake server) / ⛔ live | request → approval of exact caption/account/time → job re-checks approval + draft fingerprint → Zernio `POST /v1/posts` with `Idempotency-Key`; 207 partial and 409 duplicate handled; rejection never reaches Zernio (test) |
| Performance & learning loop | ✅ | snapshots; per-account baseline normalisation; learnings with sample sizes written as grounded facts + KG edges; guideline changes only via approval (test) |
| Reports | ✅ | brand / campaign / performance; frozen evidence; methodology, coverage, limitations, sources; HTML (escaped, CSP) for print-to-PDF; CSV exports (formula-injection safe) |
| Harness profiles | ✅ | Brand Research, Social Intelligence, Video Analysis, Creative Strategy, Content Production, Quality Review, Campaign Performance — versioned in Harness Lab; their instructions are appended to the intel prompts |
| Traces | ✅ | each run / campaign has a workflow trace; stages are spans; model calls attach to it |
| Durable job queue | ✅ | leases + heartbeats, crash recovery from checkpoints, exponential backoff, dead letter + manual retry, cancellation, timeouts, idempotency keys (tests) |
| Usage & budgets | ✅ | hard monthly caps for Firecrawl credits and Zernio requests checked before each call; per-run caps for pages and searches; usage counters; “Usage & Jobs” page |
| Security review | ✅ | see §4 |
| Docker Compose + deployment guide | 🟢 | `Dockerfile`, `docker-compose.yml`, `docs/DEPLOYMENT.md`. Image built and run here (serves UI/API, host guard enforced, data persists across restart, `master.key` 0600) — but with `SYSTEM_PACKAGES=0` because Debian mirrors are blocked in this sandbox, so the default (ffmpeg-included) build is untested |
| Multi-user accounts / roles | ⬜ | out of scope: Foundry is single-owner; hosted use requires an authenticating reverse proxy (documented) |

## 3. Integrations

| Integration | Endpoints used (source) | Tested against | Live |
|---|---|---|---|
| Firecrawl | `POST /v2/scrape` (markdown + links, main content), `POST /v2/map`, `GET /v2/team/credit-usage` — from `@mendable/firecrawl-js` 4.x | code paths shared with the direct fetcher; credit-check unit test with a fake server | ⛔ host unreachable here |
| Zernio | `GET /v1/accounts`, `GET /v1/analytics?accountId&page&limit&source=all`, `GET /v1/inbox/comments/{postId}?accountId&limit`, `POST /v1/posts` + `Idempotency-Key` — from `@zernio/node` | local fake server reproducing the SDK's response shapes | ⛔ host unreachable here |
| Web search | existing SearchService (DuckDuckGo default, Brave, Tavily, SearXNG) | override in tests | DuckDuckGo works without a key |
| Model providers (Claude, OpenAI, Gemini, Groq, OpenRouter, Ollama, custom) | existing gateway | mock provider | ⛔ needs keys / local Ollama |
| FFmpeg | ffprobe / ffmpeg CLI | real binaries in tests | ✅ |
| Transcription | whisper.cpp / whisper CLI | not installed here | 🟡 |

The platform is fully usable with **no paid API**: without a model it uses a deterministic, grounded extractor and labelled concept/draft templates; without Firecrawl it fetches pages directly (robots.txt respected); without Zernio it accepts CSV exports and pasted comments.

## 4. Security & privacy review (phase 14)

- **Secrets**: only the runtime holds keys (encrypted at rest). They are never returned by the API, never written to logs/traces (redaction), never sent to the browser and never placed in model prompts; connectors add them server-side.
- **Untrusted content**: fetched pages are stored and quoted as data. Prompts mark page text as untrusted and tell the model to ignore instructions in it; injection patterns are flagged per stage; only verbatim, grounded quotes can become facts.
- **Network**: direct fetches go through the SSRF-guarded client (private networks blocked unless explicitly enabled); robots.txt is honoured; Firecrawl/Zernio base URLs are fixed. Public social profiles are never scraped; only owner-authorized Zernio accounts are read.
- **Publishing**: approval of the exact caption/account/time; the job re-verifies the approval and a fingerprint of the draft; idempotency keys prevent double posts; drafts that fail QA cannot be scheduled.
- **Learning**: guideline changes from data require an approval; agents cannot modify instructions or security rules silently (Harness Lab versioning, existing).
- **Privacy**: comments are PII-redacted before storage, commenters are reduced to per-brand salted hashes and only analysed in aggregate. Uploaded media and transcripts stay local; transcript-derived observations reach research facts (and thus models) only if allowed globally **and** per upload.
- **Abuse limits**: fixed-window rate limiting on expensive routes; hard monthly budgets; per-run fetch/search caps; upload type allow-list and 500 MB limit; keyframe paths are confined to the brand's media directory.
- **Output safety**: report HTML is fully escaped and served with a restrictive CSP; CSV cells are protected against spreadsheet formula injection.
- **Known limits**: no authentication (local-first, single owner — see DEPLOYMENT.md before exposing it); rate limiter is in-memory per process; uploads are not malware-scanned; sentiment/language detection are approximate lexicon methods.

## 5. Database (migrations 5–6 — `brand_intelligence`, then performance/transcript/revision additions)

jobs, usage_counters, research_runs, research_stages, sources, facts (+ facts_fts), evidence, competitors, social_accounts, content_items, media_assets, video_analyses, comment_records, comment_themes, audience_insights, kg_nodes, kg_edges, kg_history (+ kg_fts), campaigns, campaign_concepts, content_drafts, publishing_jobs, performance_snapshots, learnings, brand_guidelines, reports. Migration 6 adds draft revision history, transcript segments and performance reporting counts. The upgrade test covers migrations 1–6.

## 6. Verification performed

- `npm run typecheck` (runtime + web), `npm test` — 139 passed (18 files).
- UI harness (`INTEL_DEMO=1 npx tsx apps/runtime/tests/uiHarness.ts`) seeds a **fictional** brand (“Slowbar”) from a local fixture website and a fake Zernio server, then drives the real services; screenshots 400–420 in `docs/screenshots/` (1440×900 and 1920×1080).
- Docker image built and smoke-tested as described above.

## 7. Product UI redesign (all pages)

One design system (`apps/web/src/styles.css` tokens; shared components in `ui.tsx`, `charts.tsx`, `icons.tsx`; navigation in `nav.ts`): Inter only; since v5 one light cream-paper palette (gold primary CTA, ultramarine for rare emphasis, pastel categories) with flat cards and no shadows or blur, documented in `docs/DESIGN_SYSTEM.md`; the 3D Office is a bright daytime studio and is lazy-loaded. The shell has a collapsible grouped sidebar, a lean top bar and a ⌘K command palette that searches real facts and graph nodes.

All 24 pages were redesigned or re-laid-out on that system: Office, Get Started, Brands, Brand Intelligence, Research Center (command form, 10-phase timeline, run history, truthful multi-dimension quality verdict), Knowledge Graph (Cytoscape), Competitors, Audience, Social Accounts, Content Library, Content Analysis (video + clickable transcript), Campaign Studio, Production, Calendar (month/week/day/list), Performance (measured values only, "—" when a platform did not report), Reports (library + document viewer), Agents, Harness Lab, Evaluations (run comparison), Traces (waterfall + side drawer), Improvement (proposal queue + config diff), Memory (searchable table + detail), Integrations (overview + per-service tabs) and Settings (14 categories incl. Claude API, Ollama, Firecrawl, Zernio, Budgets, Storage, Backup). Native `confirm`/`prompt` dialogs were replaced by an in-app dialog host.

Verification: every page was loaded at 1920×1080, 1440×900, 1366×768, 1024×768, 768×1024 and 390×844 with a script that fails on horizontal overflow and console errors (none remaining apart from an intentionally scrollable graph filter popover); screenshots in `docs/screenshots/redesign/`.

Not done / honest limits: the Office scene still has some character-label overlap when agents cluster; Agents, Skills & Teams, Missions, Approvals, Activity and Analytics keep their earlier structure with the new styling rather than a bespoke layout; an axe-core audit (WCAG A and AA) now reports 0 violations on the landing page, the sign-in page and 18 app pages, though it does not cover the 3D canvas or screen-reader wording; the old standalone `/landing/` page was removed in v5; the landing is `apps/web/public/site/index.html` (served at `/site/`) and the Welcome page menu item opens it.

## 8. What remains / next steps

1. Run the Firecrawl and Zernio connectors against real accounts and adjust to any response-shape differences (the code is written to the SDK types, but has not seen live traffic).
2. Ship or document a recommended transcription setup and test it end-to-end.
3. Live model evaluation of extraction quality (precision/recall on the golden benchmark with Claude and an Ollama model).
4. Optional: graph database backend behind `KnowledgeGraph`, multi-user auth if hosted use becomes a goal.

## 8. One-click key connection

- **Connect with OpenRouter** (Integrations → AI providers): OAuth PKCE. Foundry starts the sign-in, the user approves on openrouter.ai, Foundry exchanges the code for a key and stores it encrypted. The key is never shown, logged or audited (only the setting name). State is random, single-use, 10 min TTL. Code: `services/oauthConnect.ts`, routes in `api/envRoutes.ts`, 3 tests.
- **Every other key** (OpenAI, Anthropic, Gemini, Groq, Brave, Tavily, Firecrawl, Zernio) gets **Get key ↗** (opens the provider's key page) and **Paste from clipboard** (one click saves the copied key). Those providers publish no sign-in-to-key flow, so Foundry does not pretend otherwise.
- **Not verified live:** the OpenRouter exchange was tested against a mocked endpoint only (sandbox has no internet). Check it once with a real account; if OpenRouter rejects the loopback callback URL, paste the key instead.

### 8.1 Key sources verified against provider docs (via TinyFish)

| Provider | Sign-in returns a key? | What Foundry does |
|---|---|---|
| OpenRouter | **Yes** (OAuth PKCE, localhost callback on any port, `key_label`, `state`) | **Connect with OpenRouter**; key labelled "Cofoundary Social" |
| Zernio | No documented HTTP flow. The CLI's `auth:login` saves a key locally but the protocol is not published | **Get key** → zernio.com/dashboard/api-keys, paste; key format `sk_` + 64 hex |
| OpenAI, Anthropic, Gemini, Groq, Brave, Tavily, Firecrawl | No third-party sign-in-to-key flow documented | **Get key** + **Copy key name** + **Paste from clipboard** |

Every key should be named **Cofoundary Social** so it is recognisable and revocable in each dashboard (`KEY_NAME` in `envService.ts`). Note: Firecrawl and Tavily also work keyless at low limits; Brave needs an activated plan before it issues keys.

**Zernio check** (Integrations → Research and social): *Save, test and list accounts* calls `GET /v1/accounts` (read-only) and shows each connected account's platform, @username, profile and connected / needs-reconnect status. It loads automatically when the tab opens with a saved key.

**Copy-and-return detection:** after *Get key ↗*, when the user comes back to the Foundry tab, a copied key that matches the provider's known format (OpenAI, Anthropic, OpenRouter, Groq, Zernio, Firecrawl, Tavily, Gemini) triggers a "Save the … key you just copied?" prompt. Brave has no documented format, so it uses the *Paste from clipboard* button. Needs the browser's clipboard permission; if blocked, the button still works.

## AI roadmap (studio intelligence)

Status of the seven roadmap areas:

- **Built and tested:**
  - **Creative output:** wide ideas → rubric judge → top-3 development with 10 hooks each; feedback memory; creative references; learned brand voice; scoring based on the brand's own post history.
  - **Production:** own assets first; reference images; vision QA with targeted re-generation; FFmpeg clip assembly with captions, voice-over and music; per-placement resizes.
  - **Routing and cost:** Auto routing; prompt cache; project and monthly budget caps that pause and ask; Ollama detection.
  - **Research:** dated and linked trend evidence; scheduled trend and competitor watches; comment mining; semantic search.
  - **Self-improvement:** fixed test briefs and A/B prompt variants promoted only after approval.
  - **Autonomy:** weekly plan with one approval; result collection after publishing; natural-language partial edits.
  - **Safety:** claim, policy and rights checks.
- **Tests:** `apps/runtime/tests/studio-ai.test.ts` (20 tests), plus the updated `studio.test.ts`. They use the mock model, a fake image provider and local FFmpeg.
- **Not exercised against live services:** text and vision models, image edits with references, Veo image-to-video, TTS, embedding endpoints, and Zernio metric sync.

Details are in `docs/AI_ROADMAP.md`.
