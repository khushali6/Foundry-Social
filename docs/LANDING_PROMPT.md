# Foundry — the project, every page, and the landing-page build prompt

> **Superseded for design.** The navy/serif landing described in this prompt was replaced in v5 by the light landing in `apps/web/public/site/index.html` (see `docs/PAGE_DESIGN_SPEC.md` and `docs/DESIGN_SYSTEM.md`). The product description below is still accurate; the visual and asset instructions are historical.

This file has three parts:

1. **What Foundry is**: every page and feature, described plainly.
2. **The landing-page build prompt**: paste it into a site generator or hand it to a developer. It follows the same format as the "Flowmead" reference, but it is about Foundry and uses Foundry's own colours, fonts and look.
3. **Gemini prompts for the media**: 3 videos and as many images as you need, written so they drop straight into the build prompt.

---

## Part 1 — What Foundry does

**One line:** Foundry is a free, local AI marketing team. You enter your website. Seven AI colleagues read it, tell you what your brand is missing, give you ideas worth posting, write and make them, and ask you before anything is paid for or published.

**Promises the product keeps, which the website must not overstate:**
- **Free forever:** no subscription and no mandatory API key. It runs on your own computer.
- **Works with no AI at all** using built-in rules. With Ollama, a free AI that runs on the user's own computer, it writes better, and it connects automatically. Paid services such as Claude, OpenAI, Firecrawl, Zernio and media generators are optional.
- **No invented numbers:** every idea cites a real line from your site or is labelled "Suggestion". There are no predictions of views, sales or virality.
- **You approve anything paid or public:** the backend enforces this, not just the screen.

### The team (7 agents)
| Agent | Role | What they do |
|---|---|---|
| Mira | Creative Director | Runs the team and decides what is worth making |
| Noah | Research Lead | Reads your website and the evidence |
| Nia | Strategist | Compares you with competitors and picks the angle |
| Bobo | Ideation Lead | Comes up with ideas and hooks |
| Ava | Critic & QA | Checks every claim and catches mistakes |
| Leo | Production Lead | Turns approved ideas into posts and videos |
| Pip | Intern | Helps with small, read-only jobs (no publishing permissions) |

### Pages in simple view (the default)
1. **First run** (only before you have a brand)
   - Three fields: your website, what you sell, where you post (Instagram, TikTok, LinkedIn or YouTube).
   - A "Meet your team" panel and a free local AI panel.
   - A "See a demo" button opens a made-up coffee brand, *Juniper Coffee*, instantly and with no network.
2. **Home**
   - A "Your next step" box: a 3-step path (Check your brand → Pick an idea → Approve and post) with one button.
   - Below it, "At a glance" answers five questions:
     - what your brand needs;
     - ideas;
     - what the team is working on;
     - what needs your approval;
     - what we learned. This says "Nothing yet" rather than inventing anything.
3. **Brand X-Ray**
   - Live progress shows who is doing what: Noah reads → Nia compares → Bobo writes ideas → Ava checks.
   - The report covers:
     - positioning summary and key terms;
     - 11 basics, found or missing, each with the sentence it came from;
     - what's missing, with fixes;
     - 5 ideas, each labelled From your site / Fills a gap / Suggestion;
     - 10 hooks and 3 ready-to-make concepts;
     - who to talk to and a 7-day plan;
     - an optional comparison with up to 3 competitors;
     - "How this was made".
   - Share it as a self-contained HTML file or a 1200×630 PNG card, with "Hide brand name and links".
4. **Ideas:** the X-Ray's ideas and concepts, each with a **Create this** button.
5. **Create** (Creative Studio): brief → evidence → concepts → timed script → up to 3 critique rounds → **your approval** → production (images, video, voice-over at the platform's size) → quality check → report.
6. **My AI team:** a 3D startup office where every animation comes from real work. Optional.
7. **Settings:** four sections (AI, Your brand, Spending, Backup) plus links to the advanced pages.
   - **AI:** free local AI, or paste a key you already pay for; Foundry checks it and picks a model.
   - **Your brand:** edit the details or add another brand.
   - **Spending:** an optional monthly limit for paid services.
   - **Backup:** one-click backup.

### Pages behind "Show all tools"
- **Content:** Approvals · Library · Drafts · Calendar · Reports · Campaigns (weekly plan) · Growth & Learnings.
- **Research:** Research · Competitors · Audience · Signals (trends, comment pains and questions) · Video Analysis · Knowledge Graph.
- **Brand:** Brands · Brand Profile · Brand taste · Social Accounts.
- **Setup:** Connections & keys · Setup checklist.
- **Advanced:** Team settings · Skills & Teams · Harness Lab · Evaluations · Prompt lab · Traces · Memory · Activity · AI (advanced).

### Safety and reliability, in one breath
- A spend ledger with caps, which pauses and asks before going over.
- Approval gates and duplicate-post protection.
- Prompt-injection screening: instructions found on a web page are treated as data.
- A kill switch, and a full trace of every AI step.

---

## Part 2 — Landing-page build prompt

> Copy everything from here to the end of Part 2.

# Foundry — cursor-scrubbed X-Ray scan hero, live mini-dashboard and interactive feature cards (exact build prompt)

Build a landing page for **Foundry**, a free, local AI marketing team. Use one HTML file, vanilla JavaScript and one small WebGL shader, with no framework and no libraries. **Make up no customers, logos, testimonials or statistics.** Foundry has no customer claims, so the page shows what the product does instead.

The page has four stacked sections:
1. A deep-navy dusk hero with a centred serif headline. A miniature storefront is swept by a glowing scan line that follows the cursor, and a live Brand X-Ray report panel rises from behind it.
2. A cream "How it works" section with three interactive cards.
3. A navy "Meet your team" section with a looping office video and seven teammate chips.
4. A closing call-to-action over a slow dusk-sky video.

Rounding is soft (10 px on cards, 6 px on small items), and pills and circles are fully round.

The page is meant to be played with:
- the scan follows the cursor;
- the report panel tilts and its idea cards can be dragged;
- every card reacts to the pointer.

All motion must be smooth: animate only `transform` and `opacity`, use `requestAnimationFrame` with eased interpolation and no layout thrashing, keep a steady 60 fps, use `will-change` only while something is animating, and never lower image or video quality to gain speed.

## Assets (replace each placeholder with the URL of the file you generated)

1. `VIDEO_SCAN_URL`: the scan-sweep clip for the hero (2206×946, 24 fps, about 5 s, no audio). A miniature storefront on a flat pure-blue (#0000FF) background; a cyan scan beam sweeps from left to right and reveals glowing outlines.
2. `IMG_SCAN_STILL_URL`: the clip's first frame. Draw it through the same shader until the clip is cached.
3. `VIDEO_TEAM_URL`: a seamless 8 s loop of the AI team at work in a warm 3D office (16:9, no audio).
4. `VIDEO_SKY_URL`: a seamless 10 s loop of a slow dusk sky over a city skyline (16:9, no audio).
5. `IMG_CARD_STOREFRONT_URL`, `IMG_CARD_DESK_URL`, `IMG_CARD_CHART_URL`: three 21:9 illustrations on flat navy #101F31, one per "How it works" card.
6. `IMG_AVATARS_URL`: one 7:1 sheet holding seven illustrated character headshots (Mira, Noah, Nia, Bobo, Ava, Leo, Pip, in that order). Every avatar is a CSS crop of it.
7. `IMG_OG_URL`: a 1200×630 social preview image.
8. Google Fonts: Plus Jakarta Sans (400, 500, 600, 700), Instrument Serif (400 and italic) and JetBrains Mono (400). Stylesheet: `https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=JetBrains+Mono:wght@400&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap`

The logo, icons, report panel, card scenes and charts are drawn in HTML/CSS/inline SVG. The logo is a white six-point asterisk next to the serif word "Foundry".

## Colours, type, sizing (Foundry's own design tokens)

- Canvas #0A1623. Sidebar/top bar #0C1A2A. Surface #101F31. Raised #152840. Selected #1B3350.
- Lines rgba(190,215,240,.10) and .20. Text #F1F5F9, secondary at 76 %, tertiary at 54 %.
- Accents: cyan #74C7E6 (focus, active), teal #5FC9B8 (success), amber #E3B45F (warning, "missing"), red #E57F78, steel #8FB4D6, cream #F4EFE6 (document surfaces).
- Hero gradient: #0A1623 at the top, easing to #13263D, with a faint warm glow rgba(227,180,95,.10) near the bottom horizon.
- Headings: Instrument Serif 400, letter-spacing −.01 em; key words may be italic. Body and UI: Plus Jakarta Sans. Small code-like labels: JetBrains Mono.
- Design at 1440 px wide with 1 rem = 10 px. Scale the root font-size with the viewport (100vw / 144, capped at 11.5 px) so the layout scales as one piece.

## Hero (96 rem tall, overflow hidden)

**Navbar** (6.6 rem tall, 1.6 rem side padding, background transparent; it turns #0C1A2A at 90 % with a backdrop blur after 40 px of scroll):
- On the left, the white asterisk logo and "Foundry" in Instrument Serif at 2.4 rem.
- Links at 1.3 rem, white 76 %, 2.8 rem apart: How it works, Brand X-Ray, The team, Free & local, FAQ.
- On the right, "View on GitHub" (4.2 rem tall, 1 px outline at white 20 %) and "Get Foundry free" (white, #0A1623 text).

**Copy**, centred, starting 5 rem below the nav:
- A pill badge (3.2 rem tall, 1 px outline at white 20 %): a 2.3 rem cyan disc with a navy asterisk, then "FREE FOREVER · RUNS ON YOUR COMPUTER · NO KEYS" in JetBrains Mono at 1.05 rem.
- h1 on two lines: "See what your brand is missing / — in about *a minute*." White, 7 rem, line-height 1.02, with "a minute" in italic.
- "Enter your website. Seven AI teammates read it, show what's missing, and give you ideas worth posting — every point tied to a real line from your site." At 1.5 rem, white 76 %, max 62 rem wide.
- A form row that works as a demo: a 46 rem input "yourbrand.com" (4.6 rem tall, #0B1827 fill, 1 px line, cyan focus ring), a white button "Run my free X-Ray", and a text link "▷ See a demo report".
  - Submitting scrolls smoothly to the report panel and plays its "scan" state. No network call is made.
- Entrance: the four blocks rise 2 rem and fade in, 0.08 s apart (0.9 s, cubic-bezier(.2,.7,.2,1)).

**Report panel:** a 98 × 46 rem panel (#101F31, 10 px radius, 1 px line, deep-navy shadow 0 4rem 8rem rgba(0,0,0,.45)). It is centred, with its top 52 rem from the hero top, *behind* the scan layer, inside a 160 rem perspective. It slides up 8 rem and fades in on load.
- **Left rail** (17.5 rem, #0C1A2A, hairline right border):
  - the asterisk logo and "Foundry";
  - nav items Home, **Brand X-Ray** (active, #1B3350 fill, cyan left bar), Ideas, Create, My AI team, each with a 1.5-px line icon;
  - pinned at the bottom: Settings and "Show all tools".
- **Top bar** (4.9 rem):
  - breadcrumbs "My Office / **Brand X-Ray**" and a brand selector "Juniper Coffee (demo) ⌄";
  - on the right, a bell icon, a status chip "● qwen2.5:7b" with a teal dot, and a round "O" avatar.
- **Work area** (#0A1623 with a 2 rem dot grid at 6 % white):
  - Header card: an eyebrow "BRAND X-RAY · JUNIPER-COFFEE.EXAMPLE · JUST NOW", then "Juniper Coffee" in serif at 3 rem. Tags: coffee, roasted, single-origin, small-batch. A score box on the right reads **7/11** (/11 dimmed) above "basics in place".
  - Below it, a row of three draggable **idea cards** (24 rem wide, #101F31, 6 px radius), each with a number disc, a title and a source label:
    - "1 · Answer the questions buyers ask", amber label "Fills a gap";
    - "2 · Show the promise, don't describe it", teal label "From your site", with a quoted line under a 2 px teal left border: "Roasted every Monday and shipped within 48 hours.";
    - "3 · Tell the story behind the brand", teal label "From your site".
  - Dashed cyan (#74C7E6) curved connectors with continuously marching dashes join a small "Ava ✓ checked" pill at the left to each idea card.
  - A floating right panel (18 rem) titled "Your next step", with a three-dot stepper (✓ Check your brand · ② Pick an idea · ③ Approve and post) and a white "Create this" button.
  - A hint "✥ Drag the ideas" fades away after the first drag.

**Report panel interaction:**
- **Tilt:** the panel rotates toward the cursor, up to ±4.5° around the vertical axis and ±4° around the horizontal, eased at 8 % per frame, and lifts slightly as the cursor rises.
- **Drag:** each idea card can be picked up and moved anywhere in the work area (pointer capture, clamped to the area). While held it gets a cyan 2 px ring and a deeper shadow, and the connectors redraw live. Dropping shows "Saving…" and then "✓ Saved just now" in teal.
- **"Create this":** the button turns into "Your team is writing it…" with a thin cyan progress bar that fills over 2.4 s. Then the stepper advances to ③ and the button reads "Review and approve". Clicking again resets.
- **Scan state** (after the hero form is submitted): the score box counts 0 → 7 over 1.2 s, the idea cards appear one by one 0.15 s apart, and a stage line cycles "Noah is reading your site → Nia is comparing → Bobo is writing ideas → Ava is checking every claim".

**The X-Ray scan layer, the core effect.** A full-width 21:9 canvas pinned 10 rem below the hero's bottom edge, above the report panel, ignoring pointer events.
- Play the scan clip once, hidden, and store a frame about every 0.12 s (around 40 frames) as 1440×617 textures. Use `requestVideoFrameCallback` where available, otherwise seek in steps.
- A fragment shader removes the flat blue: with d = blue − max(red, green), alpha = 1 − smoothstep(.05, .26, d), and blue is clamped to max(red, green) + .02 so no blue fringe remains. Output is premultiplied.
- The cursor's horizontal position (0 at the left edge, 1 at the right) picks the frame. Smooth it with critically damped easing, and blend between the two nearest stored frames so motion is continuous. Moving the cursor across the page drags the scan beam across the storefront.
- When the cursor rests, a slow two-sine idle drift (about ±8 %) keeps the beam alive.
- The canvas also shifts up to 1.2 rem horizontally and 0.5 rem vertically against the cursor, for parallax.
- Until the clip is cached, draw the still through the same shader, with no opacity fades.
- With reduced motion, show only the still. Without WebGL, a soft navy-to-amber gradient band replaces it.
- The canvas renders at devicePixelRatio (capped at 2) and resizes on a debounced ResizeObserver, so it stays sharp and never blurs.

**"What the X-Ray checks" strip:** a marquee 4.4 rem above the hero's bottom edge, on top of the scan layer, scrolling left in a 40 s loop and fading out toward both sides.
- Each item is a 1.6 rem pill with a tiny glyph: ✓ Clear description · ✓ Obvious next step · ✓ Social links · ✓ FAQ · ✓ Reviews & proof · ✓ Brand story · ✓ Helpful content · ✓ Prices shown · ✓ Email sign-up · ✓ Specific proof points.
- Text is white 76 %, items 4 rem apart.
- This replaces a customer-logo strip, which Foundry doesn't have and won't fake.

## "How it works" (cream #F4EFE6 background, ink #0B1220, padding 9.3 rem top, 4.4 rem sides, 9 rem bottom)

- A pill tag: a 3 rem ink disc with a white asterisk, then "HOW IT WORKS" in JetBrains Mono.
- Header row, bottom-aligned: on the left, h2 "Three steps. / *One* clear next move." (5.4 rem, line-height 1). On the right, a 46.8 rem paragraph at 2 rem: "No setup maze. Foundry always shows the one thing to do next — and asks before anything is paid for or posted."
- A grid with 2.1 rem gaps: row one is two cards in a 49.8 : 84.2 width ratio, row two is one full-width card.
- Every card is 44.6 rem tall, #101F31, with a faint 4 rem dot grid, thin white arcs at 20 %, a navy fade at the bottom, and an illustration whose top edge dissolves into the navy.
- Cards rise 4 rem and fade in on scroll (IntersectionObserver, once).
- Moving the pointer over a card shifts its illustration up to 1.6 rem against the pointer.

1. **Check your brand.** "Your team reads your site and finds what's missing — in about a minute." Uses the storefront illustration. Scene: a magnifier disc (9.6 rem, white, with a navy search icon) joined by a white rod to a 7.4 rem disc showing "7/11".
   - It is a small spring-physics toy: each disc is sprung to its home position and drawn toward the cursor within about 20 rem, and it can be grabbed and flung.
   - The rod keeps the discs a fixed 12.3 rem apart.
2. **Pick an idea.** "Every idea says where it came from: your site, a gap, or a suggestion. No made-up numbers." Uses the desk illustration.
   - Scene: three translucent idea cards joined by short white lines, the first cropped by the left edge. They read "From your site", "Fills a gap" and "Suggestion", each with a one-line title and a tiny quote chip.
   - Hovering a card lifts it 0.4 rem and brightens it, and a cyan pulse runs along the lines leading to it. When idle, a pulse runs along one line every 1.4 s.
   - A cursor arrow with a black pill label (a round teammate avatar plus text) follows the pointer with a soft lag. The text changes per card: "Noah: it's on your site", "Nia: nobody covers this", "Bobo: worth a try". The arrow rests beside the second card when the pointer leaves.
3. **Approve and post.** "Your team writes it, Ava checks every claim, and nothing is made or paid for until you say yes." Uses the chart illustration. The title and text sit at the bottom-left.
   - Scene on the right 60 %: a mini approval view. A script card has three beats ("0–2s Hook", "2–12s Proof", "12–20s Call to action"), a critique line "Ava: claim checked against your site ✓", and two buttons, "Approve" (white) and "Request changes" (outline).
   - A cream dot with a halo rides a thin progress track under the pointer's horizontal position, scrubbing the steps Brief → Evidence → Ideas → Script → Critique → **Your approval** → Production → Report. The current step's label sits in a white pill beside the dot, with a dashed drop-line.
   - It rests on "Your approval".
   - **No metrics or growth percentages anywhere in this scene.**

## "Meet your team" (#0A1623, padding 9 rem 4.4 rem)

- On the left (40 %): an eyebrow "MEET YOUR TEAM", h2 "Seven teammates. / Zero salaries.", and the line "Every animation in the office comes from real work. If someone is idle, they look idle." Then a 2-column list of seven chips. Each chip has a 3.6 rem round avatar cropped from `IMG_AVATARS_URL`, the name in 1.5 rem weight 600, and the role in white 54 %:
  - Mira — Creative Director;
  - Noah — Research;
  - Nia — Strategy;
  - Bobo — Ideas;
  - Ava — Critic & QA;
  - Leo — Production;
  - Pip — Intern.
  - Hovering a chip shows its one-line job in a tooltip that fades in over 0.2 s.
- On the right (60 %): `VIDEO_TEAM_URL` in a 10 px-rounded frame with a 1 px line. It is muted, inline, looping, preload metadata, and plays only while on screen (IntersectionObserver), with the poster as its first frame.
  - The frame tilts toward the cursor by up to ±3°.
  - A small live caption pill in the corner cycles "Noah · reading your site" → "Bobo · brainstorming" → "Ava · checking claims" every 2.5 s with a cross-fade.

## "Free & local" strip (#101F31, 6 rem padding)

Three columns, each with a cyan line icon, a serif title and two lines of text:
- **Free forever.** "No subscription. No mandatory keys."
- **Runs on your computer.** "Works with no AI at all; with Ollama it connects free local AI automatically."
- **You stay in control.** "Nothing paid or public happens without your approval — enforced by the backend."

## Closing call-to-action (64 rem tall)

- `VIDEO_SKY_URL` fills the background (object-fit cover, muted, looping, playing only while visible), under a navy gradient overlay from rgba(10,22,35,.2) to rgba(10,22,35,.85).
- Centred: h2 "Your marketing team is ready. / It's *free*." Then the same website input and "Run my free X-Ray" button, and below them the line "Or open the demo — a made-up coffee brand, no website needed."

## FAQ (#0A1623)

A one-column accordion (max 80 rem). Each answer opens with a height + opacity transition measured from the content (0.35 s ease):
- Is it really free?
- Do I need an API key?
- What does "local" mean?
- Does it post for me?
- What if my site needs JavaScript?
  - The answer says honestly that such sites may read as empty, and Foundry says so in the report.

## Footer

The asterisk logo, "Foundry — a free, local AI marketing team.", and links GitHub · Docs · Privacy (placeholders). Small print: "No customer logos or statistics on this page — because we don't make them up."

## Motion rules (apply everywhere)

- Animate only `transform` and `opacity`, using one shared `requestAnimationFrame` loop. Each interactive value eases toward its target with exponential smoothing (`v += (t - v) * (1 - Math.exp(-dt * k))`), so motion stays frame-rate independent and silky at 60, 120 and 144 Hz.
- Pointer handlers only write targets; they never touch the DOM directly.
- Marquees use a CSS `translate3d` keyframe on a duplicated track.
- Images use `decoding="async"` and explicit width/height; the hero still uses `fetchpriority="high"`. Videos never upscale beyond their source size.
- With `prefers-reduced-motion`: no tilt, no drag inertia, no marquee movement and no auto pulses. Static stills replace the videos.

## Responsive

- **Up to 900 px:**
  - root scale 100vw / 80 (max 10 px);
  - nav links collapse into a menu button with a slide-down sheet;
  - the report panel narrows to 74 rem and loses its right panel;
  - section headers stack and cards become one column;
  - the team video goes below the chips.
- **Up to 560 px:**
  - root scale 100vw / 46;
  - "View on GitHub" hides; h1 is 4.6 rem;
  - the hero form stacks;
  - the report panel is 60 rem wide, offset so its left part shows;
  - h2 is 4.2 rem.
- Placeholder links do nothing. There is no horizontal scrolling at any width.

> End of the build prompt.

---

## Part 3 — Prompts for Gemini (3 videos, any number of images)

**Rules for every asset:**
- **No real brands, logos, readable real text or real people.** The characters are stylised illustrations.
- **No watermarks.**
- **Keying backgrounds:** keyed assets use flat, pure #0000FF blue with no gradient, no vignette and no shadow on the background.

### Video 1 — `VIDEO_SCAN_URL` (the hero's core effect)
> A 5-second clip, 24 fps, 2206×946 (21:9), no audio. The camera is locked off with no movement. In the centre-lower area stands a stylised miniature boutique storefront in soft 3D clay-render style: a small coffee-shop facade with an awning, a window display, a door, a hanging sign with abstract unreadable glyphs, a few potted plants, and warm interior light. The entire background is a perfectly flat, uniform pure blue (#0000FF), with no gradient, no floor, no shadow cast onto the background, and no vignette. A thin vertical beam of glowing cyan light (#74C7E6) with a soft bloom sweeps smoothly from the far left edge to the far right edge over the full 5 seconds, at a constant speed. Where the beam passes, the storefront briefly shows glowing cyan wireframe outlines and small floating check-mark and dot icons that fade out behind the beam. Before the beam arrives, the storefront is lit by warm dusk light; after the beam passes, it keeps a faint cyan rim light. The storefront itself stays perfectly still. Clean edges, crisp detail, high quality, no motion blur on the storefront, no text, no logos.

### Video 2 — `VIDEO_TEAM_URL` (Meet your team)
> A seamless 8-second loop, 16:9, 1920×1080, 24 fps, no audio. A cosy modern startup office at dusk in soft stylised 3D (Pixar-like but restrained), seen from a slow, almost imperceptible dolly-in that ends exactly where it began, so the clip loops perfectly. Seven stylised characters of varied ages, genders and skin tones work at desks with glowing monitors. One stands at a whiteboard of sticky notes, one points at a screen while another nods, one types, one reviews a printed page with a pen, one carries a coffee mug, and a younger intern waters a plant. Big windows show a city skyline in warm orange-to-navy twilight. The palette is deep navy (#0A1623) shadows, warm amber lamp light (#E3B45F) and small cyan screen glows (#74C7E6). Gentle, natural motion only, with nothing jarring. No readable text on screens or notes (abstract shapes only), no logos, no watermark.

### Video 3 — `VIDEO_SKY_URL` (closing call-to-action background)
> A seamless 10-second loop, 16:9, 1920×1080, 24 fps, no audio. A slow, calm dusk sky over a soft, stylised city skyline silhouette at the bottom fifth of the frame. Gradient from deep navy (#0A1623) at the top to warm amber (#E3B45F) glow at the horizon. Thin, high clouds drift very slowly to the left; a few windows in the skyline twinkle gently. The camera is locked off. The motion is subtle enough for a background behind white text. The loop is perfectly seamless, with no flicker. No people, no text, no logos, no birds, no aircraft.

### Images

**1. `IMG_SCAN_STILL_URL`: the hero still.** Export the first frame of Video 1. If you generate it separately instead, use:
> The same miniature coffee-shop storefront in soft 3D clay-render style, lit by warm dusk light, centred low in a 21:9 frame, 2206×946, on a perfectly flat pure blue (#0000FF) background with no gradient, floor or shadow. A thin glowing cyan beam sits at the far left edge. No text, no logos.

**2. `IMG_CARD_STOREFRONT_URL`: card 1, "Check your brand".**
> 21:9, 1800×771. A soft stylised illustration on a flat deep-navy (#101F31) background: a small storefront on a gentle hill at the bottom of the frame, rendered in muted navy and steel blue (#8FB4D6) with warm amber window light (#E3B45F) and a faint cyan outline glow (#74C7E6) along its roof edge. The top 40 % is empty navy so it can fade into the card. Minimal, calm, no text, no logos.

**3. `IMG_CARD_DESK_URL`: card 2, "Pick an idea".**
> 21:9, 1800×771. A soft stylised illustration on a flat deep-navy (#101F31) background: a desk surface along the bottom with scattered paper cards and sticky notes, one card gently glowing teal (#5FC9B8), a desk lamp casting a warm amber pool (#E3B45F), and a coffee cup. The top 40 % is empty navy. Calm, minimal, no readable text, no logos.

**4. `IMG_CARD_CHART_URL`: card 3, "Approve and post".**
> 21:9, 1800×771. A soft stylised illustration on a flat deep-navy (#101F31) background: a low horizon of rolling abstract shapes along the bottom, made of layered translucent panels like stacked film frames, with a thin cyan (#74C7E6) light trail rising gently from left to right and one warm cream dot (#F4EFE6) with a halo on it. The top 40 % is empty navy. No numbers, no axes, no text.

**5. `IMG_AVATARS_URL`: the team sheet.**
> One image, 2100×300 (7:1), with seven equal square cells in a single row, each holding a head-and-shoulders portrait of a stylised 3D character in the same soft Pixar-like style, on a flat deep-navy (#152840) circle-friendly background with soft rim light. Order, left to right:
> 1. Mira, a confident creative director in her 40s with short silver-streaked hair and a mustard scarf;
> 2. Noah, a curious researcher in his 30s with round glasses and a navy sweater;
> 3. Nia, a calm strategist in her 30s with braided hair and a teal blazer;
> 4. Bobo, a cheerful ideas person in his 20s with curly hair and a bright orange hoodie;
> 5. Ava, a precise reviewer in her 30s with a sleek bob and a white shirt, holding a pen;
> 6. Leo, a production lead in his 30s with a beard, headphones around his neck and a black tee;
> 7. Pip, a young, friendly intern with a beanie and a green cardigan.
> Varied skin tones, friendly expressions, faces centred in each cell. No text, no logos, no real people.

**6. `IMG_OG_URL`: the social preview.**
> 1200×630. Deep-navy (#0A1623) background with a warm amber horizon glow at the bottom. On the right, the miniature storefront with a cyan scan beam passing through it. On the left, empty space for text (it is added in HTML or by hand afterwards). Soft 3D clay style, crisp, no text, no logos.

**Optional extras** (generate as many as you like, in the same style and palette):
- **Favicon:** a white six-point asterisk on #0A1623, 512×512, flat vector style.
- **FAQ divider:** a thin horizontal illustration of grass and wildflowers in navy and amber, 2400×300.

### After generating
1. Upload each file somewhere public: your own hosting, GitHub Pages, or any CDN you control.
2. Replace each `*_URL` placeholder in Part 2 with its URL.
3. **Check the keying on Video 1:** the background must be one exact blue. If Gemini adds a gradient, regenerate it, or replace the background with #0000FF in a video editor before uploading.
