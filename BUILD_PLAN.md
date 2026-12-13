# Foundry — build plan (master build prompt)

Living plan for the "Master build prompt — Foundry" brief. Update the status column as work lands. Design tokens are in `docs/DESIGN_SYSTEM.md`, assets and their Gemini prompts in `docs/ASSET_MANIFEST.md`, and each page's layout in `docs/PAGE_DESIGN_SPEC.md`.

## Decisions taken with the owner (2026-12-13)

| Question | Decision |
|---|---|
| Reference screenshots | None were attached to the brief; the repo holds none. The brief's written spec, the earlier board, and the answers below are the reference. **If screenshots exist, add them under `docs/reference/` and re-run visual QA against them.** |
| Ideas and Create | Cream room, as the brief asks (the opposite of v3's all-navy). Navy sidebar and top bar kept |
| Cream room style | Contractbook reference: `#f0f0ec` canvas, flat 24 px white cards, 999 px pills, ultramarine `#1009f6` and gold `#ffba09`, **sans-serif headings only**. Existing Foundry copy kept |
| Dark rooms | Foundry navy with the brief's palette (`#0A1623`, sidebar `#0C1B2A`, cards `#112335`, borders `#263B4C`, text `#F5F3ED`, muted `#98A8B6`, teal, cyan, gold `#D8BB79`). Instrument Serif headings stay here |
| Landing hero | A 3D storefront whose lit windows show the AI team at work (asset `hero-storefront`) |
| Assets | Generated with Gemini (Imagen) by `npm run assets:generate`, after you add a Gemini key. The key could not be saved from the long session; add it under the environment's Network secrets for `generativelanguage.googleapis.com` (Bearer), then start a new session |

## Stages

| # | Stage | Status | Notes |
|---|---|---|---|
| 1 | Repository audit | Done | React + Vite + zustand + R3F web app; Express + better-sqlite3 runtime; 28 test files and 266 tests. Earlier audits: `docs/IMPLEMENTATION_STATUS.md`, `docs/redesign/README.md` |
| 2 | Design system | Done (v4) | Brief palette on the dark rooms; new `cream` room in the Contractbook style for Ideas and Create; docs updated |
| 3 | Gemini assets | **Blocked on key** | 22-asset inventory with full prompts in `scripts/assets/gemini-assets.json`; generator `scripts/assets/generate.mjs` (dry run verified; API call not yet verified). Next: `--models`, then `--yes --only hero-storefront,portrait-mira`, review, then the rest |
| 4 | Public website | Partly done | v3 landing has hero, how it works, X-Ray demo, team, production, free and local, FAQ and final CTA. To do: storefront-with-team hero (needs `hero-storefront`), a **product screenshots** section built from real app screenshots, an explicit **approval-first** section (using `approval-hands`), demo photos in the script card |
| 5 | Application pages | Partly done | See the page table below |
| 6 | Backend | Done for existing workflows | Studio pipeline, approvals enforced server-side, spend ledger, providers, Ollama, X-Ray, research, publishing. Gaps are listed per page |
| 7 | Integration | Ongoing | Ideas → Create pre-fill works; roster → inspector works |
| 8 | QA | Ongoing | Per-release checks: tsc, root build, vitest, overflow sweep at six widths, console errors, interaction scripts |
| 9 | Final polish | Not started | After assets land |

## Pages against the brief

| Page | Room | What exists | Remaining for the brief |
|---|---|---|---|
| Home | dark | Greeting, brand, next step with team image, X-Ray ring, ideas worth making, in progress, needs you, what we learned, your team | Show local AI status on Home (it is on Settings today) |
| Brand X-Ray | dark | URL input, progress, identity, quotes from the site, 11 basics matrix, missing items, ideas, concepts, audience and plan, export | Label every finding as verified fact, source-backed observation, inference, suggestion or missing. Add competitor insights from the research engine when a run exists |
| Ideas | cream (v4) | Heading, search, filters (from your site / fills a gap / suggestion), numbered tiles, evidence drawer, ready-to-make concepts, Create this pre-fills Create | Extra categories (customer questions, educational, social proof, storytelling) derived from the X-Ray basics; visual direction, CTA and evidence on each concept row |
| Create | cream (v4) | Project rail, 9-step pipeline, script table (time, visual, voice-over, on-screen), caption, hashtags, CTA, approval with cost and provider, request changes, reject, switch concept, plain-language edits, evidence used, gaps, critique rounds | Revision history view across script iterations; production permissions summary on the approval card; empty-state art (`empty-create`) |
| My AI Team | dark | 3D office, status-driven character behaviour, roster with live status, inspector (overview, tasks, messages, memory, tools), Run/Pause/Stop, activity feed | Portraits (`portrait-*`) in the inspector and roster once generated; per-agent work history and performance panels already exist in the inspector tabs — verify against the brief |
| Settings | dark | AI, your brand, spending, backup, advanced; Ollama setup; keys; providers | Check coverage for publishing integrations, approval permissions, privacy, logs and diagnostics. Some live in advanced pages today; link them from the Settings rail |
| Advanced tools | dark | All tools directory: research, competitors, audience, signals, analysis, knowledge graph, calendar, plan, reports, performance, workflows, traces | Content repurposing tool: check whether production formats already cover it before adding a page |

## Rules carried forward

No invented facts, metrics, testimonials or logos. Demo data is labelled. Nothing paid or public happens without approval, enforced by the backend. Every button works. Respect reduced motion. No emoji as icons. No external image hosting.
