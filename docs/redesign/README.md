# Redesign v5: one light system, visual QA report

v5 replaces the whole dark navy design system with one light, warm cream-paper system, with Contractbook as the only reference. It covers the landing page and every app route, modal, drawer, menu, loading state and empty state. The old rooms (`data-env`), the serif display face, the glass panels and the navy shell were deleted, not overridden. Tokens are in `docs/DESIGN_SYSTEM.md`, and page layouts in `docs/PAGE_DESIGN_SPEC.md`.

All screenshots come from the real app (runtime plus built web bundle) or the standalone landing page, captured in headless Chromium. Everything shown is demo data: **Juniper Coffee (demo)** is a made-up brand on a placeholder domain.

| # | Screen | File |
|---|---|---|
| 1 | Home: white 40 px next-step hero with illustration, brand basics ring | [01-home.webp](01-home.webp) |
| 2 | Brand X-Ray: white hero, pastel promise cards | [02-brand-xray.webp](02-brand-xray.webp) |
| 3 | Ideas: pastel covers by origin | [03-ideas.webp](03-ideas.webp) |
| 4 | Ideas: evidence drawer | [04-ideas-drawer.webp](04-ideas-drawer.webp) |
| 5 | Create: new project | [05-create-new.webp](05-create-new.webp) |
| 6 | Create: project waiting for approval, with spend and approval visible | [06-create-project.webp](06-create-project.webp) |
| 7 | My AI Team: bright daytime studio, light overlay and roster | [07-my-ai-team.webp](07-my-ai-team.webp) |
| 8 | Approvals | [08-approvals.webp](08-approvals.webp) |
| 9 | All tools | [09-all-tools.webp](09-all-tools.webp) |
| 10 | Settings: control room, keys masked | [10-settings.webp](10-settings.webp) |
| 11 | Knowledge Graph (a More tools page) | [11-knowledge-graph.webp](11-knowledge-graph.webp) |
| 12 | App at 390 px: Home, X-Ray, Ideas, Create, Campaigns, Growth, My AI Team, Settings | [12-app-phone-390.webp](12-app-phone-390.webp) |
| 13 | Landing hero at 1440 | [13-landing-hero.webp](13-landing-hero.webp) |
| 14 | Landing, full page at 1440 (scaled) | [14-landing-full-1440.webp](14-landing-full-1440.webp) |
| 15 | Landing at 390 px (four slices of the full page) | [15-landing-phone-390.webp](15-landing-phone-390.webp) |

Screenshot 6 comes from a local test server that runs the real studio pipeline with the runtime's scripted test model, so no paid AI was used.

## Checks run

| Check | Result |
|---|---|
| `tsc --noEmit` (web) | Pass |
| `npm run build` (root) | Pass |
| `npm test` (runtime vitest) | 28 files, 266 tests passed |
| Every nav route in full view (39 pages) at 1440×900 | `scrollWidth` = 1440 on all of them, no console errors |
| Dark-pixel audit on those 39 screenshots (luminance under 60 on more than 2% of the image) | No page flagged |
| Main pages at 390×844 | No page overflow. The Settings section rail and the office toolbar scroll sideways inside their own strips, as intended |
| Overlays: command palette, workspace menu, Ideas drawer | Light. The drawer opens, closes with Esc, and **Create this** pre-fills the brief |
| Landing at 1440, 820 and 390 | No page overflow, no console errors. The preview form shows the "Preview only" note and makes no network call |
| Search for old dark hex values across `apps/web/src`, `index.html` and the landing | None left. The remaining non-palette colours are reviewed exceptions (skeleton shimmer, Instagram badge) |

## Known limits

- **Gemini assets not generated.** No Gemini key was available. The inventory in `scripts/assets/gemini-assets.json` is restyled to pastel flat-editorial and includes seven avatars. Until it is generated:
  - illustrations are code-drawn flat SVG;
  - the avatar sprite is rendered from the 3D team (`scripts/assets/render-portraits.cjs`).
- **More tools pages** use the light system but keep their earlier layouts.
- **No automated accessibility audit** (axe). Contrast was checked by eye.
- **The landing download button** links to the project's GitHub repository. Change the URL in `apps/web/public/site/index.html` if the code is published elsewhere.
