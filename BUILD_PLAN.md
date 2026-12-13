# Foundry — build plan

This is a living plan. Update the status column as work lands. Related docs:

- design tokens: `docs/DESIGN_SYSTEM.md`;
- assets and their Gemini prompts: `docs/ASSET_MANIFEST.md`;
- each page's layout: `docs/PAGE_DESIGN_SPEC.md`;
- the latest visual QA: `docs/redesign/README.md`.

## Decisions taken with the owner (2026-12-13)

| Question | Decision |
|---|---|
| Design system | **One light system on every route** (v5, "complete website-wide design system replacement"). Contractbook is the only visual reference. The dark navy system, its rooms and the serif face were removed |
| Palette | Cream `#f0f0ec` background (about 70%), pearl and white cards, washed-black text, gold `#ffba09` primary CTA, ultramarine `#1009f6` for rare emphasis only, plus pastel supporting colours |
| Type | Inter only, sans headings. Scale 48 / 40 / 32 / 25 / 20 / 16 / 14 / 11 |
| Shape | Inputs 4 px, cards 24 px, hero panels 40 px, buttons and chips 999 px. No shadows, glow or glass |
| Navigation | Main: Home, Brand X-Ray, Ideas, Create, Campaigns, Growth & Learnings, My AI Team. More tools (collapsed). Advanced: Settings, AI settings, Providers, Advanced configuration |
| Copy | Existing Foundry copy kept. Landing headline "Your brand deserves its own AI marketing team." |
| Assets | Pastel flat-editorial illustrations and seven avatars, generated with Gemini by `npm run assets:generate` once a key exists. To provide the key: add a network secret for `generativelanguage.googleapis.com` (Bearer) in the environment settings, then start a new session |

## Stages

| # | Stage | Status | Notes |
|---|---|---|---|
| 1 | Repository audit | Done | React + Vite + zustand + R3F web app; Express + better-sqlite3 runtime; 28 test files, 266 tests |
| 2 | Design system | **Done (v5 light)** | Tokens in `:root` of `apps/web/src/styles.css`; old dark rules deleted; hardcoded dark hex values in TSX remapped |
| 3 | Gemini assets | **Blocked on key** | Inventory restyled to pastel flat-editorial (22 assets, 7 portraits) in `scripts/assets/gemini-assets.json`; dry run verified. Placeholders in use: code SVG illustrations (`illo.tsx`) and a code-drawn avatar sprite |
| 4 | Public website | **Done (v5 light)** | Hero, X-Ray demo, How it works, team, research-to-content, approval-first production, free and local, product screenshots (real captures), FAQ, final CTA, footer. Local Inter, no external requests |
| 5 | Application pages | **Done (v5 light)** | Every route on the light system. Home, X-Ray, Ideas, Create, My AI Team and Settings have bespoke layouts; More tools pages keep their earlier layouts |
| 6 | Backend | Unchanged | Approvals, spend ledger, duplicate protection, injection screening, kill switch, traces and providers untouched |
| 7 | Integration | Done | Ideas → Create pre-fill, roster → inspector, Welcome page opens `/site/` |
| 8 | QA | Done for v5 | tsc, root build, vitest, 39-route overflow and dark-pixel sweep at 1440, main pages at 390, landing at 1440/820/390 |
| 9 | Final polish | After assets land | Swap in the Gemini portraits and illustrations; consider bespoke layouts for More tools pages; run an axe audit |

## Rules carried forward

- No invented facts, metrics, testimonials or logos.
- Demo data is labelled.
- Nothing paid or public happens without approval, and the backend enforces this.
- Every button works.
- Respect reduced motion.
- No emoji as icons.
- No external image hosting.
