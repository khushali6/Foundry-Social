# Product design audit (v10)

Source: 36 desktop (1440) and 36 phone (390) full-length screenshots of the demo brand, single-user mode. Each screen is mapped to its implementation.

## Shared problems (fixed once, in the system)

| Problem | Where | Fix |
|---|---|---|
| Several stacked CSS layers (v1 to v9) redefine the same components; page headers, card titles and section titles each come in 2 to 3 styles | `styles.css` | One v10 layer that sets the final values for page header, section, card, empty state, banner, table, badge, tooltips and breakpoints |
| Empty states are large padded blocks inside padded cards, so a page with no data is mostly blank | `ui.tsx` `Empty`, `.state` | Compact empty state: title, one sentence, actions; no double padding |
| Always-on pulse animations on live dots and sidebar status | `.status.live`, `.sb-mate.busy`, `.rs.busy` | Static ring for "live"; motion only for loading and real transitions |
| Breadcrumb starts with "My Office /" on every page, which is not a place | `Shell.tsx` TopBar | Core pages show their name; tools show "All tools / Page" with a link back |
| Phones have only a hamburger | `App.tsx` | Bottom tab bar for the five core destinations plus More |
| Subtitles of two to three sentences that repeat safety promises | every `Page sub=` | One sentence that says what the page is for; the promise stays only where it is the point of the screen |
| Repeated "Your team..." phrasing | Home, X-Ray, Office, empty states | Name the agent or the action instead |
| Page canvas was #F7F5EF | tokens | #F5F3ED as specified |

## Screen map

| # | Screen | File | Main issues |
|---|---|---|---|
| 04 | Home | `xray/Home.tsx` | Greeting headline ("Working late.") is decoration; step chips float over empty space; five unrelated blocks at the bottom (In progress, Needs you, What we learned, Your team, Free AI) |
| 05 | Brand X-Ray | `xray/XrayPage.tsx` | Strong content; inconsistent card styles between basics grid, ideas and concepts; marketing tone in the subtitle |
| 06 | Ideas | `xray/XrayPage.tsx` | Card grid with large empty "reasoned idea" tiles |
| 07 | Create | `studio/ProjectsPage.tsx` | Right pane is an empty "Pick a project" card at first load |
| 08 | Campaigns | `studio/PlanPage.tsx` | Long subtitle; empty "No plans yet" block |
| 09 | Growth & Learnings | `intel/PerformancePage.tsx` | Three stacked empty sections |
| 10 | My AI Team | `pages/Office.tsx` | Scene, project card, activity panel and dock read as separate overlays; no per-agent "doing what / needs you" view |
| 11 | Settings | `xray/SimpleSettings.tsx` | Mixed card styles |
| 12 | All tools | `xray/ToolsView.tsx` | Done in v9 |
| 13-17 | Approvals, Library, Drafts, Calendar, Reports | `panels/ApprovalsView.tsx`, `intel/*` | Page is header plus one empty card; filter bars shown with no data |
| 18 | Research | `intel/ResearchCenter.tsx` | Long form shown above everything; run history hard to find |
| 19-21 | Competitors, Audience, Signals | `intel/*`, `studio/SignalsPage.tsx` | Empty cards; Signals tables squeezed on phones (fixed in a3f00da) |
| 22 | Video Analysis | `intel/ContentAnalysis.tsx` | Claimed measurement "on this machine" (wrong when hosted) |
| 23 | Knowledge Graph | `intel/GraphView.tsx` | No heading (fixed in 5ac10b0) |
| 24-27 | Brands, Brand Profile, Brand taste, Social Accounts | `panels/BrandsView.tsx`, `intel/*`, `studio/TastePage.tsx` | Inconsistent section headings |
| 28-31 | Setup, AI settings, Providers, Advanced | various | Done in v9; copy trimmed here |
| 32-36 | Activity, Traces, Memory, Campaign scoring, Missions | various | Done in v9; copy trimmed here |

Agent-editing pages (Team settings, Skills, Harness, Evaluations, Prompt lab, Improvement) stay hidden under the team lock and are not part of this pass.

## Outcome

Every row above was addressed in the v10 commit; see `docs/redesign/UI_INVENTORY.md` (v10 section) for what changed on each screen.
Checks on the final build: web typecheck and build pass; runtime tests 321 passed, 6 skipped; axe 0 violations on 28 pages; 36 desktop and 36 phone screenshots with no page errors and no horizontal overflow; every page title matches its menu label.
The live office panel was checked against a real workflow run: the failing task, the pending approval and the activity lines all came from runtime events.
