# Asset manifest (v5, light)

Every asset is self-hosted under `apps/web/public/site/assets/`. The app reuses them through `/site/assets/…`. Nothing is loaded from external image hosts, stock libraries or font CDNs: the landing page serves its own Inter file, and the app bundles Inter through `@fontsource-variable/inter`.

## In use

| File | What it is | Used by | Size |
|---|---|---|---|
| `team-portraits.webp` | 1024 × 256 sprite of the four teammates, in this order: Mira, Noah, Ava, Leo. Rendered from the same Rocketbox bodies as the office and the landing, facing the camera with a smile, by `scripts/assets/render-portraits.cjs`. Replaced the flat, code-drawn `avatars-flat.webp`, which did not look like the 3D team | Landing team rail, steps and thread; login page; app `Avatar` component (`.av-face`) | 36 KB |
| `demo/product-yuzu-morning.webp` | Product photo for the homepage demo. Lumen & Leaf is a fictional demo brand; the photo comes from its demo site (lumen-and-leaf.vercel.app) | Landing “One brand. One brief.” demo, production step (the reference for the can) |
| `demo/reel.mp4`, `demo/reel-poster.webp`, `demo/shot-1..4.webp`, `demo/take1.webp` | The final Reel in the demo: a 10 s, 720 × 1280 clip with sound, supplied by the project owner (made with Google Gemini, whose mark it carries), re-encoded with FFmpeg for the web. The poster, shot thumbnails and the take-1 still are frames from it; “take 1” is a still from the same clip, shown as the version Ava sends back. No transcript was made, so the demo shows no captions over it | Landing demo: production, review and publish steps. Loaded only when its step is on screen; muted until the visitor presses Sound on |
| `/brand/ovelle-icon.svg`, `ovelle-64.png`, `ovelle-128.png`, `ovelle-256.png`, `ovelle-180.png`, `ovelle-512.png` | The Ovelle logo: three paper ribbons swirling around a play-shaped opening, one lit apricot, on a navy tile. Artwork supplied by the project owner; the PNGs are resized cuts of it (180 and 512 full-bleed for app icons, the rest with transparent rounded corners) and the SVG embeds the 128 px cut. `/site/assets/logo3d.js` is an original WebGL model of the same mark, written for this project. | Favicon, app sidebar, sign-in and landing logo, share image |
| `shots/home.webp`, `xray.webp`, `ideas.webp`, `settings.webp`, `team.webp` | 1440 × 900 screenshots of the running app with the demo brand Juniper Coffee (demo) | Landing hero (home), team section (team), product screenshots section | 48–96 KB each |
| `shots/create.webp` | Create project waiting for approval. Captured from a local test server running the real studio pipeline with the scripted test model, so no paid AI was used | Landing product screenshots | 48 KB |
| `og.png` | 1200 × 630 light social preview | Landing `og:image` | 140 KB |
| `fonts/inter-latin-wght-normal.woff2` + `OFL-Inter.txt` | Inter variable font (SIL Open Font License) | Landing page | — |

**Removed in v5** (dark or off-brief): `team.mp4`, `sky.mp4`, `scan.mp4`, `team-poster.webp`, `sky-poster.webp`, `card-storefront.webp`, `scan-still.webp` and `avatars.webp`. The old serif landing at `apps/web/public/landing/` was deleted as well.

**Removed with the homepage demo:** the Brand X-Ray evidence section (Juniper Coffee page, eleven checks, evidence threads) and its Hairline line figure `hairline/proof.html`. The X-Ray itself is unchanged in the app.

These are drawn in code from the palette:

- `apps/web/src/illo.tsx`: flat geometric illustrations for the Home next step and for empty states (next, xray, ideas, create, team, growth, empty, settings);
- the landing's inline SVG illustrations on the three "From research to published content" cards;
- idea covers (solid pastel blocks by origin), the basics ring, the pipeline stepper and the X-Ray matrix;
- the 3D office backdrop: a flat pastel daytime panorama in `office/materials.ts`.

## Gemini asset inventory — status: **not generated**

The single source of truth is `scripts/assets/gemini-assets.json`. In v5 every entry was restyled to the light direction: **pastel flat-editorial illustration**, plus bright editorial photos for the demo brand. There is no navy, no dusk, no 3D render and no robots. The inventory includes **seven matching agent avatars** (`portrait-*`).

`scripts/assets/generate.mjs` builds each prompt from the lead line, composition, lighting, aspect ratio and house style. It calls Gemini's image API, encodes the result as WebP q80 with ffmpeg, and logs the model and a prompt hash in `apps/web/public/site/assets/gen/generated.json`.

```
npm run assets:generate                       # dry run: prints all full prompts, calls nothing
npm run assets:generate -- --models           # lists the image models your key can use
npm run assets:generate -- --yes --only portrait-mira,hero-storefront
npm run assets:generate -- --yes              # everything that does not exist yet
```

Every image is a paid call on your Google account, so nothing is generated without `--yes`. Generate one portrait and the hero first, review them, then generate the rest.

**Status:** the dry run works. No image has been generated yet: no Gemini key was available in the session, so the endpoint and default model are also not verified. To unblock it:

1. Add the key as a network secret for `generativelanguage.googleapis.com` (Bearer) in the environment settings.
2. Start a new session.
3. Run `--models` to check which image models the key can use.

House styles:

- **flatEditorial:** Flat pastel editorial illustration in one consistent house style, like a modern print magazine: simple geometric shapes, clean confident outlines in washed black #1A1A1A, flat colour blocks only. Background warm cream #F0F0EC or pearl #F7F7F3. Pastel palette: sky #ADD3E5, thistle #E3C7DE, mint #C9F5E6, soft peach #FFD6AA, with gold #FFBA09 as the bright accent and at most one small ultramarine #1009F6 detail. Friendly, bright, optimistic, generous negative space. No gradients, no shadows, no glow, no 3D render, no dark or night scenes, no navy, no neon, no robots, no futuristic tech, no text, no logos, no watermarks.
- **editorialPhoto:** Bright editorial product photography, soft natural daylight, true-to-life colour, 50mm lens look, very soft shadows, cream linen and pale-wood surfaces, airy light palette with pastel sky, thistle or gold accents. Made-up demo brand: no real brand names, no readable text on packaging, no logos, no people's faces unless stated. Never dark or moody.


### A. Landing

| File | Style | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|---|
| `gen/hero-storefront.webp` | flatEditorial | 16:10 · 2400 px | Landing hero focal point (right column), apps/web/public/site/index.html | A bright flat editorial illustration of a friendly small creative studio seen through a big shop window, where a seven-person marketing team works together. |
| `gen/hero-backdrop.webp` | flatEditorial | 21:9 · 2560 px | Atmospheric backdrop behind the landing hero and the final CTA | A calm, wide flat editorial landscape of pastel hills and a gold sun on a cream sky, with lots of empty space for a headline. |
| `gen/approval-hands.webp` | flatEditorial | 4:3 · 1600 px | Landing 'Approval-first production' section | A flat editorial illustration of a hand about to tick 'approve' on a printed content script. |
### B. AI office

| File | Style | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|---|
| `gen/office-overview.webp` | flatEditorial | 16:9 · 2400 px | My AI Team loading backdrop and landing 'Meet the team' poster | A bright flat isometric illustration of a friendly startup office where a four-person creative team works and plays. |
| `gen/portrait-mira.webp` | flatEditorial | 1:1 · 1024 px · cut-out | Agent inspector header and landing team chips (Mira, Creative Director) | Portrait of Mira, the team's creative director. |
| `gen/portrait-noah.webp` | flatEditorial | 1:1 · 1024 px · cut-out | Agent inspector header (Noah, Researcher) | Portrait of Noah, the team's researcher. |
| `gen/portrait-ava.webp` | flatEditorial | 1:1 · 1024 px · cut-out | Agent inspector header (Ava, Critic and QA) | Portrait of Ava, the team's critic and quality reviewer. |
| `gen/portrait-leo.webp` | flatEditorial | 1:1 · 1024 px · cut-out | Agent inspector header (Leo, Production) | Portrait of Leo, the team's production specialist. |
| `gen/office-props.webp` | flatEditorial | 1:1 · 1600 px | Empty states (no activity yet, no team tasks) | A tidy flat editorial knolling of friendly startup-office props. |
### C. Juniper Coffee (demo)

| File | Style | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|---|
| `gen/juniper-bag.webp` | editorialPhoto | 4:5 · 1080 px | Demo brand imagery in the X-Ray demo, Ideas covers and the landing script card. Label as demo. | A blank-label kraft coffee bag for a made-up small-batch roaster. |
| `gen/juniper-beans.webp` | editorialPhoto | 4:5 · 1080 px | Ideas cover / reel thumbnail background (demo) | Freshly roasted coffee beans tumbling from a scoop, macro. |
| `gen/juniper-roasting.webp` | editorialPhoto | 16:9 · 1920 px | Brand storytelling idea and campaign examples (demo) | A small-batch coffee roaster cooling beans in a garage workshop. |
| `gen/juniper-lifestyle.webp` | editorialPhoto | 4:5 · 1080 px | Social creative examples (demo) | A calm home pour-over coffee moment in morning light. |
### D. Marketing content

| File | Style | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|---|
| `gen/reel-thumb-roast-date.webp` | editorialPhoto | 9:16 · 1080 px | Create production showcase: Reel thumbnail (demo, no text — titles are added in code) | Vertical reel thumbnail of a hand presenting a coffee bag. |
| `gen/carousel-cover-questions.webp` | editorialPhoto | 4:5 · 1080 px | Create production showcase: carousel cover (demo) | Clean flat lay for a coffee FAQ carousel cover. |
| `gen/campaign-farm.webp` | editorialPhoto | 1:1 · 1080 px | Campaign visual example (demo) | Ripe coffee cherries on a highland farm. |
| `gen/product-ad.webp` | editorialPhoto | 4:5 · 1080 px | Product advertisement example (demo) | Bright premium product shot of a blank-label coffee bag on a sky-blue seamless backdrop. |
### E. Cream workspace

| File | Style | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|---|
| `gen/empty-ideas.webp` | flatEditorial | 3:2 · 1200 px | Ideas empty state | A flat editorial illustration of three blank idea cards on a board. |
| `gen/empty-create.webp` | flatEditorial | 3:2 · 1200 px | Create empty state | A flat editorial illustration of simple content-creation tools. |

Rules for every generated image:

- Demo-brand images (Juniper Coffee) are labelled **demo** wherever they appear. They show no real brand, logo, readable text, customer, metric or testimonial.
- Titles and UI text are never baked into images; they are rendered in code on top.
- Portraits are rendered with a transparent background and sit on the page's ivory in round frames.

## Character art

The four teammates appear in two forms:

- in the 3D office, as GLB characters (licences in `docs/DESIGN.md`);
- in 2D, as the faces in `team-portraits.webp`, rendered from the same 3D bodies.

The matching Gemini portraits are listed above (`portrait-*`).
