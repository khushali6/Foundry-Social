# Redesign v2: visual QA report

Screenshots taken from the real app (runtime + built web bundle) and the standalone landing page in headless Chromium. Everything shown is demo data: **Juniper Coffee (demo)** is a made-up brand on a placeholder domain.

| # | Screen | File |
|---|---|---|
| 1 | Home: command centre | [01-home.webp](01-home.webp) |
| 2 | Brand X-Ray: intelligence lab (full page, scaled) | [02-brand-xray.webp](02-brand-xray.webp) |
| 3 | Ideas: discovery gallery | [03-ideas.webp](03-ideas.webp) |
| 4 | Ideas: evidence drawer | [04-ideas-drawer.webp](04-ideas-drawer.webp) |
| 5 | Create: new project | [05-create-new.webp](05-create-new.webp) |
| 6 | Create: project waiting for approval (pipeline, next action, approval gate) | [06-create-project.webp](06-create-project.webp) |
| 7 | Settings: control room | [07-settings.webp](07-settings.webp) |
| 8 | Themed tool pages (Approvals, Library, Drafts, Calendar, Brand Profile, Traces, Harness Lab, AI advanced, Campaigns) | [08-themed-tool-pages.webp](08-themed-tool-pages.webp) |
| 9 | App at 390 px (Home, X-Ray, Ideas, Settings, Create) | [09-app-phone-390.webp](09-app-phone-390.webp) |
| 10–15 | Landing: hero, six steps, team, production, free & FAQ, footer | `10-…15-landing-*.webp` |
| 16 | Landing at 390 px | [16-landing-phone.webp](16-landing-phone.webp) |

Screenshot 6 used a project produced by the runtime's scripted test model, so no paid AI was involved. It went through the real pipeline: evidence, concepts, script, two critique rounds, then waiting for approval.

## Checks run

| Check | Result |
|---|---|
| `tsc --noEmit` (web) | pass |
| `npm run build` (root) | pass |
| `vitest run` (runtime) | 266 passed, 2 skipped |
| Horizontal page overflow: Home, X-Ray, Ideas, Settings at 1440×900, 1280×800, 1024×768, 768×1024, 390×844, 360×800 | none (`scrollWidth` = viewport width at every size). At ≤ 390 px the Settings section tabs scroll sideways inside their own strip, as intended |
| Create project workspace at 1440 and 390 | no overflow; the pipeline scrolls the current step into view on phones |
| Landing at all six viewports | no page overflow, no console errors |
| Console / page errors during the sweeps | none |
| Ideas interactions | the filter shows 3 "fills a gap" tiles; the drawer opens and closes with Esc; **Create this** opens Create with the brief pre-filled |
| Editorial contrast | hardcoded `#fff` text replaced with `var(--hi)` in 8 files; the alias variables (`--dim`, `--muted`, …) are re-declared per environment |

## Known limits (not done in this round)

- **No new generated imagery.** This environment has no image-generation tool. The redesign uses the existing videos and posters plus code-drawn visuals. `docs/ASSET_MANIFEST.md` has ready-to-use prompts for the empty states, office hero, footer landscape and demo campaign thumbnails.
- **My AI Team / 3D office:** unchanged. The agent inspector was not built.
- **Advanced and tool pages:** they get the editorial or tech environment but keep their earlier layouts.
- **Landing download button:** it links to the project's GitHub repository. Change the URL in `apps/web/public/site/index.html` if the code is published somewhere else.
