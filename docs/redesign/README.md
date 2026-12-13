# Redesign v3 → v4: visual QA report

**v4 update (master build prompt):** Ideas and Create moved into a cream room styled after the Contractbook reference, with sans headings, pill buttons and flat cards. The dark rooms now use the brief's exact palette. Screenshots 1 and 3–6 are v4; the rest are v3 and unchanged in v4.

v3 follows the reference board: a dark navy application shell on every page, cream only for content you will publish (the Create script), teal and sky-blue for interaction, and the same sidebar, top bar, spacing and type everywhere. Each page keeps its own layout and feel: lab, gallery, studio, office, decision desk, directory, control room.

All screenshots come from the real app (runtime plus built web bundle) or the standalone landing page, taken in headless Chromium. Everything shown is demo data: **Juniper Coffee (demo)** is a made-up brand on a placeholder domain.

| # | Screen | File |
|---|---|---|
| 1 | Home: command centre | [01-home.webp](01-home.webp) |
| 2 | Brand X-Ray: intelligence lab | [02-brand-xray.webp](02-brand-xray.webp) |
| 3 | Ideas: cream room in the Contractbook style (v4, full page) | [03-ideas.webp](03-ideas.webp) |
| 4 | Ideas: evidence drawer (v4) | [04-ideas-drawer.webp](04-ideas-drawer.webp) |
| 5 | Create: new project (v4 cream room) | [05-create-new.webp](05-create-new.webp) |
| 6 | Create: project waiting for approval (v4 cream room; gold "your turn" callout and approval frame) | [06-create-project.webp](06-create-project.webp) |
| 7 | My AI Team: office with mission card, dock (Run / Stop) and live roster | [07-my-ai-team.webp](07-my-ai-team.webp) |
| 8 | My AI Team: a teammate selected from the roster opens the inspector | [08-my-ai-team-inspector.webp](08-my-ai-team-inspector.webp) |
| 9 | Approvals: Pending / Approved / History | [09-approvals.webp](09-approvals.webp) |
| 10 | All tools: directory by category, with search | [10-all-tools.webp](10-all-tools.webp) |
| 11 | Settings: control room | [11-settings.webp](11-settings.webp) |
| 12 | App at 390 px (Home, Ideas, Create, My AI Team, All tools, Approvals) | [12-app-phone-390.webp](12-app-phone-390.webp) |
| 13 | Landing: split hero with the AI team | [13-landing-hero.webp](13-landing-hero.webp) |
| 14 | Landing: six-step node stepper | [14-landing-how-it-works.webp](14-landing-how-it-works.webp) |
| 15 | Landing: the product (demo X-Ray) | [15-landing-product.webp](15-landing-product.webp) |
| 16 | Landing: production, with the example script on cream | [16-landing-production.webp](16-landing-production.webp) |
| 17 | Landing: "Your brand. Supercharged." twilight footer | [17-landing-footer.webp](17-landing-footer.webp) |
| 18 | Landing at 390 px | [18-landing-phone-390.webp](18-landing-phone-390.webp) |

Screenshots 4 and 6 come from a local test server that runs the real studio pipeline with the runtime's scripted test model, so no paid AI was used. The project went through evidence, concepts, script and two critique rounds, then stopped at your approval.

## What changed against the board feedback

| Feedback | v3 |
|---|---|
| "Ideas … feels like a different product from Home" | The editorial room is navy (`#0b1726`) with warmer light. Cream is now only the `.paper` surface |
| Create: "retain the structure but unify the colours" | Same structure, navy studio. The script is the one cream sheet, placed right before **Approve production** |
| Landing: "storefront and city skyline … don't communicate the actual AI marketing team product" | Hero shows the AI team video with "Mira is briefing the team"; How it works is a six-step stepper with each step's teammate; the footer is a code-drawn twilight meadow under "Your brand. Supercharged."; the storefront scan and the city sky video are gone |
| My AI Team: "deserve a much stronger redesign" | Navy glass HUDs, a dock with Run / Pause / Resume / Stop, a roster of all seven teammates with live status from the store, and the inspector opened from the roster |
| Show all tools | New **All tools** page grouped into Content, Research, Brand, Setup and Advanced, with search |
| Approvals with Pending / Approved / History | Added, using the existing data and decision buttons |

## Checks run

| Check | Result |
|---|---|
| `tsc --noEmit` (web) | pass |
| `npm run build` (root) | pass |
| `npm test` (runtime vitest) | 28 files, 266 tests passed |
| App page overflow: Home, X-Ray, Ideas, Create, My AI Team, Settings, All tools, Approvals at 1440×900, 768×1024, 390×844 | `scrollWidth` = viewport width at every size. At 390 px the office toolbar and the Settings section tabs scroll sideways inside their own strips, as intended |
| Landing at 1440, 1280, 1024, 768, 390 and 360 | no page overflow, no console errors |
| Create project workspace at 1440 and 390 | no overflow, no errors |
| My AI Team roster | 7 chips. Clicking one opens the inspector and sets `aria-pressed`; clicking again closes it. On phones the dock hides while the inspector covers the screen |
| Ideas drawer | opens, closes with Esc, and **Create this** pre-fills the brief |
| Console and page errors during all sweeps | none |

## Known limits

- **No generated imagery.** This environment has no image-generation tool. Idea cards keep typographic covers instead of the board's photos, and the footer meadow is drawn in code. `docs/ASSET_MANIFEST.md` has prompts.
- **Create versions and thumbnails** from the board are not built: there are no rendered thumbnails before production.
- **The 3D office scene** (models, lighting, camera) is unchanged; only its overlay is new. In headless screenshots the characters need about 10 s to load.
- **Advanced and tool pages** use the navy rooms but keep their earlier layouts.
- **Landing download button** links to the project's GitHub repository. Change the URL in `apps/web/public/site/index.html` if the code is published elsewhere.
