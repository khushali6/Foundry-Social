# UI inventory (Studio redesign)

Every screen in the app and on the landing page, where its data comes from, and how it was checked. Navigation is defined once in `apps/web/src/nav.ts`; the tab-to-component map is in `apps/web/src/App.tsx`.

"Real" means the screen reads the runtime API for the signed-in workspace. Nothing in the app is a static mockup.

## Main tabs

| Tab (id) | Component | Data | States covered |
|---|---|---|---|
| Home (`home`) | `xray/Home.tsx` | Brand, X-Ray, ideas, projects, approvals | First run, no brand, brand with X-Ray, work waiting for you |
| Brand X-Ray (`xray`) | `xray/XrayPage.tsx` | `/api/xray` report with quotes from the site | Empty, running, report, share card |
| Ideas (`opportunities`) | `xray/XrayPage.tsx` (`OpportunitiesView`) | Ideas from the X-Ray and research, each labelled by source | Empty, list, drawer |
| Create (`create`) | `studio/ProjectsPage.tsx` | Projects, plan, approval, spend reservation | New project, in progress, waiting for approval, done |
| Campaigns (`plan`) | `studio/PlanPage.tsx` | Weekly plan | No plan, plan drafted |
| Growth & Learnings (`performance`) | `intel/PerformancePage.tsx` | Imported or connected metrics only | No data (no invented numbers) |
| My AI Team (`office`) | `pages/Office.tsx` + `office/*` | Live presence, tasks, messages, traces | Idle, working, waiting for approval; agent panel |
| Settings (`setup`) | `xray/SimpleSettings.tsx` | Models, keys, content type, budget, backup | Local AI, hosted, no key |

## More tools (listed on All tools, `xray/ToolsView.tsx`)

Approvals, Library, Drafts, Calendar, Reports, Research Center, Competitors, Audience, Signals, Video Analysis, Knowledge Graph, Brands, Brand Profile, Brand taste, Social Accounts, Setup checklist, Missions (legacy), Campaign scoring, Traces, Memory, Activity, AI settings, Providers and Advanced configuration. Each reads its own runtime endpoint and shows an empty state that says what to do next.

## Reachable only from other screens

These tabs exist in `App.tsx` but are not in the main navigation: `harness`, `evals`, `improve`, `profiles`, `skills`, `analytics`, `ops`, `promptlab`. Some open from links inside other screens (Skills, Harness Lab, All tools); the rest are older screens kept for existing links. They received the Studio tokens and type but no layout changes.

## Team controls (fixed team)

The team is exactly Mira, Noah, Ava and Leo. Owners can choose AI models, keys and environment, and the content type. There is no screen to add, remove or rename teammates.

## Landing page (`apps/web/public/site/index.html`)

| Section | Content | Data |
|---|---|---|
| A. Hero | Headline, both calls to action, a real app screenshot | Screenshot of the running app with the demo brand |
| Team layer | The four teammates rendered live in 3D from the app's own models (`src/landing/studio.ts`); whoever is in view steps forward and waves | Labelled as a greeting, not activity; flat portraits without WebGL |
| B. Brand X-Ray | A demo coffee site, the 11 real checks (7 found, 4 missing), evidence threads | Demo brand, labelled "made up"; check names match `apps/runtime/src/intel/xray.ts` |
| C. Team | Portrait, role, real personality text from `apps/runtime/src/agents/defaults.ts` | Real |
| D. Workflow | Eight steps; the sequence stops at the approval gate until you press Approve | Illustrative; describes the real backend gate |
| E. Production | Example script, image, video, voice-over and editing lanes with cost notes | Demo script, labelled |
| F. Free and local | Local vs hosted, costs, what leaves your machine | Matches `docs/PRIVACY.md` |
| G. Call to action | GitHub, Open the app, Docs | — |

## Checks run for this redesign

- All 31 navigable routes opened at 1440 × 900: no page errors, no horizontal scroll.
- Landing page at 1440, at 390 and with JavaScript off: no errors, no horizontal scroll. Hallmark sloplint: 0 FAIL.
- `npm run typecheck`, `npm run build -w @foundry/web` and the runtime suite (321 passed, 6 skipped).

## Accessibility audit (axe-core 4.10, WCAG 2.0/2.1 A and AA)

Run against the landing page, the sign-in page and 18 app pages (Home, Brand X-Ray, Ideas, Create, Campaigns, Growth & Learnings, Settings, Approvals, Library, Calendar, Reports, Research, Brands, Brand Profile, Knowledge Graph, Traces, Activity, Providers) with the demo brand.

- First run: one rule failed, colour contrast, on about 260 elements. The secondary text colour `#6b7480` measured 4.34:1 on ivory.
- Fixes: secondary text is now `#5f6873` (5.19:1 on ivory), tag text is a darker shade of its own colour, out-of-month calendar days are no longer faded, and text on the sky evidence card uses ink.
- Final run: 0 violations on all 20 pages.
- Not covered by axe: the 3D office canvas, keyboard order through every dialog, and screen-reader wording. These were checked by hand only where noted elsewhere.
