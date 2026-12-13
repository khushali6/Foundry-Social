# Page design spec (v5, light)

This spec covers what each page is for and how it is laid out. Every page uses the one light system in `docs/DESIGN_SYSTEM.md`: there are no rooms and no per-page palettes. Moving from Home to any tool keeps the same cream canvas, pearl sidebar, white cards and gold primary action.

| Page | Status |
|---|---|
| Landing (`/site/`) | Rebuilt light in v5 |
| Home | Built (white 40 px hero next-step card) |
| Brand X-Ray | Built (pastel promise cards, light basics matrix) |
| Ideas | Built (pastel category covers) |
| Create | Built (approval and spend always visible) |
| Campaigns, Growth & Learnings | Main nav; existing layouts on the light system |
| My AI Team | Bright daytime 3D studio and light overlay |
| Settings | Built (control room; keys masked) |
| Approvals, All tools | Built |
| More tools pages (Library, Calendar, Reports, Knowledge Graph, Traces, Harness Lab, Evals, Prompt lab, Memory, Activity, Skills, Team settings, Improvement, Providers, Advanced configuration) | Light system; earlier layouts kept |

---

## Landing — "Your brand deserves its own AI marketing team."

The landing is a single file with its own CSS and vanilla JavaScript. It uses local Inter and makes no external requests. It uses the same tokens as the app.

1. **Navigation:** logo, section links, **Get Foundry free** (gold). On phones the links move into a menu sheet.
2. **Hero:**
   - **Left column:**
     - the badge "Free · runs on your computer · no keys needed";
     - the headline, with *its own AI marketing team* in ultramarine (the page's one ultramarine moment);
     - the supporting line "Seven AI teammates research your brand, find what's missing, develop original ideas and turn them into content you approve.";
     - **Get Foundry free** (gold) and **Explore the demo** (outline);
     - differentiator pills;
     - the X-Ray preview field. It is preview only: it makes no network call and says so.
   - **Right column:** a sky 40 px panel with a real Home screenshot and a Mira caption.
3. **X-Ray demo:** a light copy of the X-Ray report for the demo brand. You can drag the ideas, then press Create. Below it, a ticker lists what the X-Ray checks.
4. **How it works:** six white step cards with pastel icon nodes, each naming the teammate who owns the step.
5. **Meet your seven AI teammates:** chips with flat avatars, next to a real My AI Team screenshot.
6. **From research to published content:** three interactive cards (the basics ring, the idea cursor, the approval scrub), each with a flat SVG illustration.
7. **Approval-first production:** a gold-framed example script (demo brand) and the formats, with what is free and what needs a provider you choose.
8. **Free and local:** pastel cards (no subscription, runs on your computer, you stay in control) and the "what runs where" stack.
9. **Product screenshots:** four real captures (X-Ray, Ideas, Create, Settings) of the running app with the demo brand, labelled "Nothing here is a mock-up".
10. **FAQ:** white cards.
11. **Final CTA and footer:** a white CTA box with the same preview form, an oversized concrete "Foundry" wordmark, and links to GitHub, Docs, and Privacy & local data.

## Home

- Date and domain line, then "Good morning. Here's where {brand} stands."
- **Next step:**
  - a white 40 px hero card with the 3-step progress, a 25/700 title, one gold action, and a flat illustration that changes with the state (X-Ray, ideas, create, team);
  - **Brand basics** ring beside it, with the real found / total count and up to three missing basics.
- Ideas worth making, In progress, Needs you, What we learned (empty until real results exist), Your team, Free AI on this computer.

## Brand X-Ray

- Contents rail: Overview · The 11 basics · What's missing · Ideas · Hooks · Concepts · Audience & plan · Rivals · How it was made.
- **Overview:** a white 40 px hero with the brand name (700), summary, key terms, the basics ring, and share controls.
- **Promises:** pastel quote cards (sky / thistle / mint), each with a source link.
- **Basics matrix:** 11 white cells with 16 px radius. Found cells are forest; missing cells are a pale gold tint; the selected cell gets an ink ring. A white evidence card shows the quote, or says plainly that nothing was found.
- What's missing, ideas, hooks, concepts, audience and plan, rivals (optional), and the method, which includes "not a prediction of views".

## Ideas

- "Ideas" title, search, filter pills with counts (All · From your site · Fills a gap · Suggestion).
- **Tiles:**
  - a pastel cover by origin (sky = from your site, thistle = fills a gap, mint tint = suggestion) with number, format and the evidence quote, in ink text;
  - a body with origin label, title, why, **Why this idea**, and **Create this** (ink pill).
- **Drawer (white):** idea, why it matters, format, source, highlighted evidence, Create this, Copy.

## Create

- Header with the pipeline sentence and **New project** (gold).
- **Project rail.** It becomes a horizontal scroller on narrow screens.
- **New project:** "What should your team make?" over the brief form.
- **Project workspace:**
  - pipeline stepper and brief;
  - the deliverable and **spend chips**;
  - the ultramarine **"your turn" callout** when it needs you;
  - claims and policy;
  - **Approve production** with cost and provider shown;
  - plain-language edits, report, assets, script, behind the scenes, evidence.
- Approval, spend caps, duplicate protection and retry logic are unchanged.

## My AI Team

- **Office:** a bright daytime 3D studio with a light floor, white desks and monitors, a pastel panorama, a gold sofa and a sky-blue ping-pong table.
- **Mission card** (white): "Your team is ready." when idle.
- **Activity feed** (white).
- **Dock:** Run (gold), Stop, focus, zoom, labels, effects.
- **Roster:** seven flat avatars with live status.
- **Inspector:** opens from the roster.
- Everything shown comes from the store and the API.

## Settings

- "Settings" with three always-on facts: data stays on this computer · nothing paid without your approval · nothing posts without your OK.
- Section rail: AI · Your brand · Spending · Backup · Advanced. At 390 px it scrolls sideways inside its own strip.
- Keys are always masked. Ollama setup, own keys and spending limits are unchanged.

## Approvals and All tools

- **Approvals:** Pending / Approved / History tabs with real counts. Approval cards show the teammate's face.
- **All tools:** search plus category cards that open every page.

## Honest scope

- **Gemini assets not generated.** No Gemini key was available. The pastel inventory and prompts are ready in `scripts/assets/gemini-assets.json`. Until they exist:
  - illustrations are code-drawn flat SVG (`illo.tsx` and inline SVG on the landing);
  - the seven avatars are a code-drawn placeholder sprite (`scripts/assets/flat-avatars.py`).
- **More tools pages** use the light system but keep their earlier layouts.
- **No automated accessibility audit** (axe) has been run.
