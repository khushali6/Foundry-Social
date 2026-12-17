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
- Second run, after the advanced-page redesign: 7 more pages added (All tools, Setup checklist, Advanced configuration, AI settings, Memory, Missions, Campaign scoring). One failure: the setup progress bar had no accessible name. It now has one. 0 violations on all 27 pages.
- Not covered by axe: the 3D office canvas, keyboard order through every dialog, and screen-reader wording. These were checked by hand only where noted elsewhere.

## Advanced pages (redesign)

The six pages that edit how agents behave (Team settings, Skills, Harness, Evaluations, Prompt lab, Improvement) stay out of navigation. The team lock removed them in commit 3b3498b, and the API refuses those edits. They were not redesigned or re-exposed.

Reachable advanced pages and what changed:

- **All tools**: an index of five groups (title and one line on the left, links on the right) instead of icon-tile cards. Removed a dead link to the hidden Improvement page. The "Advanced" blurb no longer names hidden pages.
- **Setup checklist**: one vertical list. The open step unfolds in place; each row says Done, Optional or Needed. No uppercase step labels. The Workspace step now reads differently on a hosted server: it no longer claims data stays on the user's computer.
- **Activity**: grouped by day, with the agent's face and a clock time per row, and a quiet category word instead of a chip on every line. Problems get a red rule.
- **Traces**: titles wrap to two lines instead of being cut off; the timeline comes first, with toggle chips for kinds, Previous/Next step controls and a duration column. Agent sessions sit below and say plainly when there is nothing to replay. Drawer headings are sentence case; glyph buttons became icons with words.
- **Advanced configuration, AI settings, Campaign scoring, Missions**: page titles now match their navigation labels; the two older tools carry an "Older tool" eyebrow. The kill-switch status reads "Off: work runs normally" or "Engaged: all work stopped" instead of "armed"/"ENGAGED". The Mode line is accurate in hosted mode.
- **Fix**: the page entrance animation kept a filled transform, which made each page a containing block and clipped fixed drawers and modals to the page area. It now fills backwards only.
- **Page titles match the menu.** Campaigns (was Weekly plan), Growth & Learnings (Performance), Drafts (Production), Library (Content Library), Audience (Audience Intelligence), Video Analysis (Content Analysis), Research (Research Center), Providers (Integrations), Setup checklist (Set up Foundry); Brand Profile keeps the brand's name as its title with "Brand Profile" above it. Buttons and hints that named the old pages were updated too. Knowledge Graph has no visible title (the graph fills the page), so it has a screen-reader heading. Home keeps its greeting as the title.

## v10 product refinement

- **Home**: one working surface. The page title is the brand name; the main column holds the next step (three-step tracker, one action), current work (approvals, running projects, busy teammates, all from real records) and ideas; the side column holds brand basics, learnings and the AI model. The greeting, the large portraits and the duplicate team block are gone.
- **Brand X-Ray**: one quote style; the 11 basics are a checklist with an evidence panel; plain numbering; a hook note that repeats on every hook is shown once or not at all.
- **Ideas**: tiles are the idea itself (source, format, title, idea, quote, reason). The empty cover blocks and their placeholder lines are gone.
- **Create**: on wide screens the detail pane opens the project that needs you, else the newest one, instead of a blank "Pick a project" card. Project titles are headings, not display type. Errors read as sentences without the internal code.
- **Campaigns**: the plan form sits beside the plans it produces. Platform names are capitalised.
- **My AI Team**: see DESIGN_SYSTEM.md. The sidebar team strip is hidden on this page because the panel already lists the team. 3D labels use the teammates' portraits with a status dot.
- **Activity**: event types are written as words; template small talk is hidden behind a "Small talk" toggle.
- **Library**: filters appear once there is content.
- **Settings**: no marketing promises in the header; the storage line is accurate for local and hosted mode.
