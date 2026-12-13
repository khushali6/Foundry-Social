# Asset manifest

All assets are self-hosted under `apps/web/public/site/assets/`, and the app reuses them through `/site/assets/…`. Nothing is loaded from external image hosts or stock libraries. The only external resource is Google Fonts on the landing page; the app bundles its fonts.

## In use

| File | What it is | Used by | Size |
|---|---|---|---|
| `scan.mp4`, `scan-still.webp` | Storefront "X-Ray scan" video and still (from the owner's Gemini videos) | **Not shown in v3.** The storefront hero was removed because it did not say "AI marketing team". The scan module skips loading when its container is absent, so these files are never downloaded. Kept for a future X-Ray explainer | — |
| `team.mp4`, `team-poster.webp` | AI team in the 3D office | Landing **hero** (v3, with the caption "Mira is briefing the team") and team section; the Home next-step card background | — |
| `sky.mp4`, `sky-poster.webp` | Dusk skyline | `sky-poster.webp`: the third "What it feels like" card. `sky.mp4` is **no longer used**: the v3 footer is a code-drawn twilight meadow | — |
| `avatars.webp` | Sprite of the seven teammates in one row, in this order: Mira, Noah, Nia, Bobo, Ava, Leo, Pip | Landing chips and steps; app `Avatar` component (`background-size: 700% 100%`, x = i × 100/6 %) | — |
| `card-storefront.webp` | Storefront card art | Landing "What it feels like" card 01 (Check your brand) | — |
| `og.png` | 1200 × 630 social preview | Landing `og:image` | — |

Everything else in the redesign is drawn in code:

- idea covers: gradients tinted by idea origin, plus a hairline pattern;
- the basics ring and pipeline stepper: SVG and CSS;
- the X-Ray matrix: CSS hatching;
- the canvas grid in tech pages: CSS gradients;
- the landing footer meadow (v3): gradient sky, CSS stars, three layered SVG hills, mist and ten CSS fireflies;
- the landing six-step stepper: inline SVG icons in glowing CSS circles.

## Gemini asset inventory (v4) — status: **not generated yet**

The single source of truth is `scripts/assets/gemini-assets.json`. Each entry records a lead prompt, composition, lighting, aspect ratio, target width, house style and intended use. `scripts/assets/generate.mjs` builds the full prompt from these fields, with the house style text appended, so all images share one art direction. It calls Gemini's image API (Imagen, through the OpenAI-compatible endpoint), resizes and encodes WebP q80 with ffmpeg, and logs the model and a prompt hash for every file in `apps/web/public/site/assets/gen/generated.json`.

```
npm run assets:generate                       # dry run: prints all 22 full prompts, calls nothing
npm run assets:generate -- --models           # lists the image models your key can use
npm run assets:generate -- --yes --only hero-storefront,portrait-mira
npm run assets:generate -- --yes              # everything that does not exist yet
```

Every image is a paid call on your Google account, so nothing is generated without `--yes`. Generate the hero and one portrait first, review them, then generate the rest. Set `GEMINI_IMAGE_MODEL` to change the model (default `imagen-3.0-generate-002`). The key comes from `GEMINI_API_KEY`, or in a Claude Code cloud session from a network secret for `generativelanguage.googleapis.com`.

**Status:** the script's dry run works. No image has been generated yet, because this session had no Gemini key. The endpoint and default model are not verified: run `--models` first, once a key exists.

House styles:

- **studio3d:** Stylised 3D render in one consistent house style: soft clay-like PBR materials, rounded friendly proportions, subtle subsurface scattering on skin, gentle global illumination, shallow depth of field. Palette anchored on deep navy #0A1623 and #112335 with warm lamp light (#F2C27A), muted teal #5FC9B8 and sky blue #74C7E6 accents and soft gold #D8BB79 highlights. Premium, calm, cinematic. No text, no logos, no watermarks, no robots, no pixel art.
- **editorialPhoto:** Editorial product photography, natural window light, true-to-life colour, 50mm lens look, gentle shadows, linen and warm-wood surfaces, restrained warm-neutral palette with a single deep-navy accent. Made-up demo brand: no real brand names, no readable text on packaging, no logos, no people's faces unless stated.
- **flatEditorial:** Flat editorial illustration on a warm off-white #F0F0EC background: simple geometric shapes, pastel colour blocks in sky #ADD3E5 and thistle #E3C7DE, one ultramarine #1009F6 element, a hand-drawn gold #FFBA09 scribble accent. Print-magazine feel, generous negative space, no text, no gradients, no shadows.

### A. Landing

| File | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|
| `gen/hero-storefront.webp` | 16:10 · 2400 px | Landing hero focal point (right column), apps/web/public/site/index.html | A miniature 3D storefront at dusk whose lit windows show a small AI marketing team working inside a cosy creative studio. |
| `gen/hero-backdrop.webp` | 21:9 · 2560 px | Atmospheric backdrop behind the landing hero and the final CTA | A calm, wide twilight street atmosphere with distant warm window lights and a large empty navy sky. |
| `gen/approval-hands.webp` | 4:3 · 1600 px | Landing 'Approval-first production' section | Hands about to sign off a printed content script on a wooden desk, editorial and calm. |

### B. AI office

| File | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|
| `gen/office-overview.webp` | 16:9 · 2400 px | My AI Team loading backdrop and landing 'Meet the team' poster | A cosy isometric 3D startup office with a seven-person creative team at work and play. |
| `gen/portrait-mira.webp` | 1:1 · 1024 px · cut-out | Agent inspector header and landing team chips (Mira, Creative Director) | Portrait of Mira, the team's creative director. |
| `gen/portrait-noah.webp` | 1:1 · 1024 px · cut-out | Agent inspector header (Noah, Researcher) | Portrait of Noah, the team's researcher. |
| `gen/portrait-nia.webp` | 1:1 · 1024 px · cut-out | Agent inspector header (Nia, Strategist) | Portrait of Nia, the team's strategist. |
| `gen/portrait-bobo.webp` | 1:1 · 1024 px · cut-out | Agent inspector header (Bobo, Ideation) | Portrait of Bobo, the team's ideas person. |
| `gen/portrait-ava.webp` | 1:1 · 1024 px · cut-out | Agent inspector header (Ava, Critic and QA) | Portrait of Ava, the team's critic and quality reviewer. |
| `gen/portrait-leo.webp` | 1:1 · 1024 px · cut-out | Agent inspector header (Leo, Production) | Portrait of Leo, the team's production specialist. |
| `gen/portrait-pip.webp` | 1:1 · 1024 px · cut-out | Agent inspector header (Pip, Intern) | Portrait of Pip, the team's intern. |
| `gen/office-props.webp` | 1:1 · 1600 px | Empty states on dark pages (no activity yet, no team tasks) | A tidy top-down knolling of cosy startup-office props. |

### C. Juniper Coffee (demo)

| File | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|
| `gen/juniper-bag.webp` | 4:5 · 1080 px | Demo brand imagery in the X-Ray demo, Ideas covers and the landing script card. Label as demo. | A blank-label kraft coffee bag for a made-up small-batch roaster. |
| `gen/juniper-beans.webp` | 4:5 · 1080 px | Ideas cover / reel thumbnail background (demo) | Freshly roasted coffee beans tumbling from a scoop, macro. |
| `gen/juniper-roasting.webp` | 16:9 · 1920 px | Brand storytelling idea and campaign examples (demo) | A small-batch coffee roaster cooling beans in a garage workshop. |
| `gen/juniper-lifestyle.webp` | 4:5 · 1080 px | Social creative examples (demo) | A calm home pour-over coffee moment in morning light. |

### D. Marketing content

| File | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|
| `gen/reel-thumb-roast-date.webp` | 9:16 · 1080 px | Create production showcase: Reel thumbnail (demo, no text — titles are added in code) | Vertical reel thumbnail of a hand presenting a coffee bag. |
| `gen/carousel-cover-questions.webp` | 4:5 · 1080 px | Create production showcase: carousel cover (demo) | Clean flat lay for a coffee FAQ carousel cover. |
| `gen/campaign-farm.webp` | 1:1 · 1080 px | Campaign visual example (demo) | Ripe coffee cherries on a highland farm. |
| `gen/product-ad.webp` | 4:5 · 1080 px | Product advertisement example (demo) | Premium product advertisement shot of a coffee bag on deep navy. |

### E. Cream workspace

| File | Aspect / width | Intended use | Prompt (lead line) |
|---|---|---|---|
| `gen/empty-ideas.webp` | 3:2 · 1200 px | Ideas empty state (cream room) | A flat editorial illustration of three blank idea cards on a board. |
| `gen/empty-create.webp` | 3:2 · 1200 px | Create empty state (cream room) | A flat editorial illustration of simple content-creation tools. |

Rules for every generated image:

- Demo-brand images (Juniper Coffee) are labelled **demo** wherever they appear, and show no real brand, logo, readable text, customer, metric or testimonial.
- Titles and UI text are never baked into images; they are rendered in code over them.
- The portraits are generated on a flat `#0F1E30` background. Imagen does not output transparency, so a cut-out needs a background-removal pass. Until then they are used in round or square frames on navy, where the flat background blends in.

## Character art

The seven teammates appear in the 3D office as GLB characters (licences in `docs/DESIGN.md`) and in 2D as the `avatars.webp` faces. The matching waist-up portraits for the agent inspector are listed in group B above (`portrait-*`).
