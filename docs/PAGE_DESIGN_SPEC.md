# Page design spec (v2)

What each page is for, its environment, how it is laid out, and what was built. Status key:

- **Built**: redesigned layout shipped this round.
- **Themed**: picks up the new environment and tokens, but its layout is unchanged.

| Page | Env | Status |
|---|---|---|
| Landing (`/site/`) | cinema + editorial sections | Built |
| Home | cinema | Built |
| Brand X-Ray | cinema | Built |
| Ideas | editorial | Built |
| Create (projects) | editorial | Built |
| Settings | tech | Built |
| My AI Team (3D office) | cinema | Unchanged this round |
| Approvals, Library, Drafts, Calendar, Campaigns, Reports, Brand Profile, Brand taste | editorial | Themed |
| AI (advanced), Connections, Traces, Harness Lab, Evals, Prompt lab, Memory, Activity, Skills, Team settings, Improvement, All settings | tech | Themed |

---

## Landing — "Your brand has a marketing team now."

1. **Navigation:** a transparent bar that turns solid on scroll. Links: How it works, Brand X-Ray, The team, Production, Free & local, FAQ. Buttons: View on GitHub, Get Foundry free.
2. **Hero** (centred, so the scanned storefront below stays the focus):
   - badge, then a serif h1 with *marketing team* in italic, then the supporting line from the brief;
   - two CTAs: Get Foundry free (jumps to the footer download) and Explore the demo (runs the in-page demo report);
   - a differentiator row in mono: Free forever · Runs on your computer · No mandatory API key · No subscription · Your approval first;
   - a secondary "Try the X-Ray on your site" field.
3. **Interactive product demo:** the existing X-Ray panel with draggable ideas, connecting wires and Create this.
4. **X-Ray showcase:** the scan video/canvas and the "What the X-Ray checks" ticker.
5. **How it works (cream):** three interactive cards; the third is the approval toy.
6. **Six steps (navy, new):**
   - six columns, each with a number, title, a line of text and the teammate who owns that step;
   - the last step's top bar is amber (approval);
   - 3 columns under 1100 px, 1 column under 560 px.
7. **Meet the team:** the seven teammates with roles and tooltips, next to the team video.
8. **Creative production (cream, new):**
   - an example script card for the demo brand: timed beats, voice-over, on-screen text, caption, and the evidence line it rests on;
   - a list of formats with what is free (local FFmpeg editing, resizes, your own photos) and what needs a provider you choose;
   - an honest note that a part that can't be made is marked missing, never faked.
9. **Free & local:** three pillars plus a new "what runs where" stack:
   - built-in rules (always free);
   - Ollama (free, optional);
   - one local database;
   - your own keys (paid, only if you add them; billed by that service).
10. **FAQ:** the five existing questions.
11. **Footer (new, Driftbar-inspired composition, all original content):**
    - the sky video full-bleed behind the final CTA;
    - an oversized "Foundry" serif wordmark fading into mist;
    - a blurred bar with the logo, honesty line and links (GitHub, Docs, Privacy & local data).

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

- Huge serif "Ideas" with a search field.
- Filter pills with counts: All · From your site · Fills a gap · Suggestion.
- Tiles:
  - a typographic cover in navy, tinted by origin: number, format, and the evidence quote (or "Your site doesn't say this yet.");
  - an editorial body: origin label, title, why, then "Why this idea" and **Create this**.
- **Drawer:** idea, why it matters, format, where it came from, highlighted evidence with source links, Create this, and Copy.
- **Ready-to-make concepts:** lettered A/B/C rows with hook and beats.

## Create — guided studio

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

## Settings — control room

- Mono "Settings" title, plus three always-on facts with teal dots: data stays on this computer · nothing paid without your approval · nothing posts without your OK.
- Numbered section rail (AI, Your brand, Spending, Backup, Advanced) that follows the scroll.
- The same sections and actions as before. Advanced adds a direct Connections & keys button.

## Not redesigned this round (honest scope)

- **My AI Team / 3D office:** unchanged. The requested agent inspector and office improvements are still to do.
- **Advanced and tool pages:** they get the tech or editorial environment, so they are coherent with the new design, but they keep their previous layouts.
