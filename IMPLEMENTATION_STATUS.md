# Foundry — implementation status

Legend: ✅ implemented and covered by automated tests · 🟢 implemented, verified by hand / screenshots only · 🟡 partial · ⛔ blocked here (needs credentials or network this sandbox does not have) · ⬜ not done.

“Tested” means the automated suite (`npm test`: 134 passing, 2 skipped; mock model, fake external servers, a local fixture website). **Nothing in this repository has been run against a real Claude, Firecrawl, Zernio or Ollama account** — those hosts are unreachable from the environment it was built in. Integration code follows the official SDKs' request/response shapes (see “Integrations”).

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
                                          │     │   production.ts  drafts (Nia), alternatives (Bobo), QA (Ava)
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
| Content production + QA | ✅ | Nia drafts per platform, Bobo alternative, Ava QA: length/hashtag limits per platform, restrictions, unsubstantiated claims vs grounded evidence, virality promises, competitor mentions, alt text, media present, guideline conflicts |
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

One design system (`apps/web/src/styles.css` tokens; shared components in `ui.tsx`, `charts.tsx`, `icons.tsx`; navigation in `nav.ts`): Instrument Serif for editorial titles, Plus Jakarta Sans for UI, JetBrains Mono for technical text; navy/steel palette with restrained cyan/teal/amber/red; solid content panels (no backdrop blur on cards); the 3D Office is the only cinematic surface and is lazy-loaded. The shell has a collapsible grouped sidebar, a lean top bar and a ⌘K command palette that searches real facts and graph nodes.

All 24 pages were redesigned or re-laid-out on that system: Office, Get Started, Brands, Brand Intelligence, Research Center (command form, 10-phase timeline, run history, truthful multi-dimension quality verdict), Knowledge Graph (Cytoscape), Competitors, Audience, Social Accounts, Content Library, Content Analysis (video + clickable transcript), Campaign Studio, Production, Calendar (month/week/day/list), Performance (measured values only, "—" when a platform did not report), Reports (library + document viewer), Agents, Harness Lab, Evaluations (run comparison), Traces (waterfall + side drawer), Improvement (proposal queue + config diff), Memory (searchable table + detail), Integrations (overview + per-service tabs) and Settings (14 categories incl. Claude API, Ollama, Firecrawl, Zernio, Budgets, Storage, Backup). Native `confirm`/`prompt` dialogs were replaced by an in-app dialog host.

Verification: every page was loaded at 1920×1080, 1440×900, 1366×768, 1024×768, 768×1024 and 390×844 with a script that fails on horizontal overflow and console errors (none remaining apart from an intentionally scrollable graph filter popover); screenshots in `docs/screenshots/redesign/`.

Not done / honest limits: the Office scene still has some character-label overlap when agents cluster; Agents, Skills & Teams, Missions, Approvals, Activity and Analytics keep their earlier structure with the new styling rather than a bespoke layout; no automated accessibility audit (axe) was run — focus states, labels and reduced-motion are in the stylesheet but contrast was checked by eye only; the standalone `apps/web/public/landing/index.html` (served at `/landing/`) is a separate single-file page and is not linked from the app.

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
