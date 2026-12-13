# Page design spec (v4)

What each page is for, its environment, how it is laid out, and what was built. Status key:

- **Built**: redesigned layout shipped this round.
- **Themed**: picks up the new environment and tokens, but its layout is unchanged.

| Page | Env | Status |
|---|---|---|
| Landing (`/site/`) | navy throughout; cream only for the example script | Rebuilt in v3 |
| Home | cinema | Built |
| Brand X-Ray | cinema | Built |
| Ideas | cream (Contractbook style) | Built; cream room in v4 |
| Create (projects) | cream (Contractbook style) | Built; cream room in v4 |
| Settings | control room | Built |
| All tools | control room | New in v3 |
| My AI Team (3D office) | cinema | Redesigned overlay in v3 (roster, dock, inspector) |
| Approvals | studio | Header and tabs in v3 |
| Library, Drafts, Calendar, Campaigns, Reports, Brand Profile, Brand taste | studio | Themed |
| AI (advanced), Connections, Traces, Harness Lab, Evals, Prompt lab, Memory, Activity, Skills, Team settings, Improvement, All settings | control room | Themed |

---

## Landing — "Your brand has a marketing team now."

v3 follows the reference board. v2's storefront scan and city skyline did not say "AI marketing team", so the page now leads with the team itself.

1. **Navigation:** a transparent bar that turns solid on scroll. Links: How it works, Brand X-Ray, The team, Production, Free & local, FAQ. Buttons: View on GitHub, Get Foundry free.
2. **Hero (split):**
   - left: badge, serif h1 "Your brand has a *marketing team* now.", supporting line, **Get Foundry free** and **Explore the demo**, the mono differentiator list, and a "Try the X-Ray on your site" field;
   - right: the real team video (`team.mp4`, poster `team-poster.webp`) in a rounded frame with the caption "Mira is briefing the team";
   - stacks under 900 px.
3. **How it works:** a six-step node stepper (glowing circles joined by a line), each with an icon, a title, one line of text and the teammate who owns it. Step 5, **You approve**, is amber. It becomes a vertical list on phones.
4. **The product (demo brand):** a "THE PRODUCT · DEMO BRAND" label over the interactive X-Ray panel (draggable ideas, wires, Create this) and the "What the X-Ray checks" ticker.
5. **What it feels like:** three interactive cards; the third is the approval toy.
6. **Meet the team:** the seven teammates with roles and tooltips, next to the team video.
7. **Creative production (navy):** the example script card is the one cream `.paper`-style surface on the page: timed beats, voice-over, on-screen text, caption, and the evidence line. Next to it: the formats, with what is free and what needs a provider you choose, plus the note that a part that can't be made is marked missing, never faked.
8. **Free & local:** three pillars and the "what runs where" stack (built-in rules, Ollama, one local database, your own keys).
9. **FAQ:** the five existing questions.
10. **Footer, "Your brand. *Supercharged.*":** a code-drawn twilight meadow (gradient sky, stars, layered SVG hills, mist and ten slow fireflies that stop under reduced motion), then the final CTA, an oversized "Foundry" wordmark, and a bar with GitHub, Docs and Privacy & local data. The sky video is no longer used here.

Every button works:

- GitHub links open the project repository;
- Docs opens `docs/`;
- Privacy goes to the FAQ;
- demo and X-Ray buttons run the in-page demo.

## Home — creative command centre

- Mono date and domain line, then a serif greeting: "Good evening. / *Here's where {brand} stands.*"
- Top band:
  - next step (with the 3-step progress) over the team poster;
  - **Brand basics** ring showing the real found / total count, plus up to three missing basics.
- **Ideas worth making:** the top three X-Ray ideas, numbered, colour-coded by origin, each with Create this.
- Two columns: **In progress** and **Needs you** (with a count).
- Three columns:
  - **What we learned** (empty until real results exist; says so);
  - **Your team** (avatars, with a teal ring while busy);
  - **Free AI on this computer**.

## Brand X-Ray — intelligence lab

- Sticky contents rail on the left: Overview · The 11 basics · What's missing · Ideas · Hooks · Concepts · Audience & plan · Rivals · How it was made.
- **Overview:**
  - meta line, a big serif brand name, the summary, key terms as mono chips, method facts;
  - the 170 px basics ring;
  - share controls: HTML report, PNG card, anonymise option, rerun.
- **Promises:** quotes from the site with source links.
- **Basics matrix:** 11 cells (found = teal check; missing = hatched amber). Selecting a cell fills the sticky evidence panel with the quote, or says plainly that nothing was found on the pages read.
- **What's missing:** numbered gaps, each with a fix.
- Ideas, hooks, concepts, audience and 7-day plan, rivals (optional), and method, including "not a prediction of views".

## Ideas — creative discovery gallery

v4: cream room. Covers are solid blocks (ultramarine = from your site, thistle = fills a gap, sky = suggestion), headings are sans 700, filters and buttons are pills, and "Create this" on tiles is a black pill.

- Huge serif "Ideas" with a search field.
- Filter pills with counts: All · From your site · Fills a gap · Suggestion.
- Tiles:
  - a typographic cover in navy, tinted by origin: number, format, and the evidence quote (or "Your site doesn't say this yet.");
  - an editorial body: origin label, title, why, then "Why this idea" and **Create this**.
- **Drawer:** idea, why it matters, format, where it came from, highlighted evidence with source links, Create this, and Copy.
- **Ready-to-make concepts:** lettered A/B/C rows with hook and beats.

## Create — guided studio

v4: cream room. "Your turn" is a gold callout when it needs you (ultramarine otherwise), the approval card has a gold frame, and New project and Approve & produce are the gold pills.

- Header: "Creative studio" eyebrow, serif "Create", the full pipeline sentence, and counts (projects / in progress / need you) beside **New project**.
- Left rail: the projects with their status. It becomes a horizontal scroller under 1000 px.
- **New project:** "What should your team make?" over the existing BriefForm. Its advanced options stay collapsed, which gives the progressive disclosure.
- **Project workspace:**
  - meta, serif title, status, Cancel;
  - the **pipeline stepper**, then the brief as a pull quote, then the deliverable and spend chips;
  - the **next-action callout** (amber when it needs you), then claims and policy;
  - **Approve production** (with an amber halo), edit in plain words, schedule;
  - report, assets, script;
  - **Behind the scenes**, collapsed once a script exists: critique rounds and the concept funnel;
  - evidence used.
- All approval, spend-cap, duplicate-protection and retry logic is unchanged. Only the layout changed.

## My AI Team — the office

The 3D office stays the page. The overlay was redesigned to match the board:

- **Mission card** (top left, navy glass): mono eyebrow (Project / Mission / Brand research / Studio), serif title, progress, and the link to open or review. When idle it reads "Your team is ready." Team statistics (success, average task, tokens, cost) sit at the bottom of the card, and only once tasks have finished.
- **Activity** (top right): the live event feed, unchanged.
- **Dock** (bottom centre): **Run** (opens the composer) or **Pause / Resume**, **Stop** (asks first), focus, reset and zoom, labels, effects.
- **Roster** (below the dock): all seven teammates with face, name and live status. When someone is busy their real caption replaces the status. Click a teammate to open the inspector; click again to close it.
- **Inspector:** the existing `AgentPanel` (overview, tasks, messages, memory, tools, message box, focus, pause, retry), now headed with the teammate's face. The dock moves left so it is never hidden behind it.
- Everything shown is read from the store and the API. Nothing is simulated.

## Approvals — decision desk

- Eyebrow "Your decisions" over a serif "Approvals".
- Tabs: **Pending** (the full approval cards with Approve / Request changes / Reject, unchanged), **Approved**, **History**, each with a real count.
- Approval cards show the teammate's face.

## All tools — directory

- Serif "All tools" with a search across every page.
- Five category cards: **Content**, **Research**, **Brand**, **Setup**, **Advanced** (the last one is amber). Each lists its pages as buttons that open them.
- The footer explains simple and full views and switches between them.
- In simple view, the sidebar's "Show all tools" now opens this page instead of flipping the whole sidebar.

## Settings — control room

- Serif "Settings" title (v2 used mono), plus three always-on facts with teal dots: data stays on this computer · nothing paid without your approval · nothing posts without your OK.
- Numbered section rail (AI, Your brand, Spending, Backup, Advanced) that follows the scroll.
- The same sections and actions as before. Advanced adds a direct Connections & keys button.

## Not done in v3 (honest scope)

- **No generated imagery.** This environment has no image-generation tool, so idea cards keep typographic covers instead of the board's photos, and the footer meadow is drawn in code. `docs/ASSET_MANIFEST.md` lists prompts for these.
- **Create versions and thumbnails:** the board shows a version strip with thumbnails. The data model has script iterations but no rendered thumbnails before production, so this was not added.
- **The 3D office scene itself** (models, lighting, camera) is unchanged; only its overlay was redesigned.
- **Advanced and tool pages** use the navy rooms but keep their earlier layouts.
