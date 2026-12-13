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

## Wanted (not generated: this build had no image-generation tool)

These would add warmth. Each has a prompt written for Gemini (or any image model), in the same style as the existing videos. Put the results in `apps/web/public/site/assets/` with these file names, as WebP at quality 80 or below.

### 1. `empty-ideas.webp`: empty state for Ideas (1200 × 800)
> Stylised 3D illustration, soft clay-like materials, warm cream background (#f4f1e8). A small creative studio corner: a cork board with three blank index cards pinned with brass pins, a mug of pencils, morning light from the left casting long soft shadows. Muted palette of cream, navy (#0a1623), teal (#5fc9b8) and amber (#e3b45f). No text, no logos, no people. Calm, editorial, generous empty space on the right for a headline.

### 2. `empty-create.webp`: empty state for Create (1200 × 800)
> Same style as above. A tidy wooden desk seen from three-quarter view with an open notebook, a closed laptop, a small film clapper and a phone on a tiny tripod. Cream background, soft daylight, navy and amber accents. No text, no brand marks, no people.

### 3. `office-hero.webp`: Home hero alternative (1600 × 900)
> Cinematic stylised 3D render of a small startup office at dusk, seen through a large window: seven distinct cartoon teammates (diverse, friendly, rounded proportions) at desks, one at a whiteboard with sticky notes, warm desk lamps, deep navy night sky (#0a1623) with soft cyan city glow. Matches a Pixar-like short-film look. No readable text, no logos.

### 4. `footer-landscape.webp`: painted version of the footer meadow (2400 × 1200)
> Wide atmospheric dusk skyline, low horizon in the bottom 30% of the frame, layered haze and mist, sky graded from deep navy at the top (#0a1623) to warm peach near the horizon. Soft, painterly, cinematic. Leave the top 60% calm and empty for large typography. No text, no logos, no people.

### 5. `campaign-preview-1…3.webp`: production showcase thumbnails (1080 × 1350 each)
> Clean product photograph for a made-up specialty coffee brand: a kraft paper bag with a blank label beside a glass pour-over, morning window light, linen surface, warm neutral palette. Clearly a demo product: no real brand names or logos. Variants: (1) bag and pour-over, (2) hands weighing beans on a scale, (3) a close-up of beans tumbling.

Each wanted image must be labelled as **illustrative / demo** wherever it appears. None of them may show a real customer, logo, metric or testimonial.

## Character art

The seven teammates appear in the 3D office as GLB characters (see `docs/DESIGN.md` for licences) and in 2D as the `avatars.webp` faces. A matching full-body set for the agent inspector would need a prompt per character. Use this one, swapping in each name and role:

> Front-facing stylised 3D character portrait, waist up, soft studio light, plain navy background (#0f1e30). {Name}, the team's {role}: {one visual trait}. Friendly, rounded Pixar-like proportions, consistent with the other six teammates. No text.
