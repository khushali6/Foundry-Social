# Foundry design system (v2)

One system and three moods. Every token lives in `apps/web/src/styles.css` (`:root` and the `[data-env=…]` blocks). The landing page, `apps/web/public/site/index.html`, is a standalone file that repeats the same values in its own `:root`, so it never depends on the app bundle.

## 1. Principles

1. **Evidence before decoration.** A visual is only there if it shows something real: a quote from the site, a count, a status. No invented metrics, logos or testimonials.
2. **One clear next move per screen.** Home, Create and the X-Ray each lead with a single primary action.
3. **Your approval is a visible gate.** Approval steps always use amber, so nothing that costs money or posts in public looks routine.
4. **Calm by default, motion on purpose.** Animation is for state changes (drawer, step, ring) and is turned off under `prefers-reduced-motion`.
5. **Demo data is labelled.** Demo brands show "(demo)" in their name, the X-Ray demo banner, and "Example · demo brand" on the landing page.

## 2. Environments

The canvas (`<main id="canvas">`) gets `data-env` from `envOf(tab)` in `App.tsx`. Each environment overrides **colour variables only**, so every component adapts to it without changes. The sidebar, top bar and modals sit outside the canvas and stay navy, which keeps the shell stable.

| Environment | Pages | Mood | Canvas | Headline type |
|---|---|---|---|---|
| `cinema` (default) | Home, Brand X-Ray, My AI Team, Brands, Research | Night-sky navy, soft light from the top right | `#0a1623` with a cyan/amber glow | Instrument Serif |
| `editorial` | Ideas, Create, Approvals, Library, Drafts, Calendar, Campaigns, Reports, Brand Profile, Brand taste | Warm paper, ink type, like a creative studio wall | `#f4f1e8` cream | Instrument Serif, large |
| `tech` | Settings, AI (advanced), Connections, Traces, Harness Lab, Evals, Prompt lab, Memory, Activity, Skills, Team settings, Improvement, All settings | Instrument panel: darker, gridded, tighter radii | `#070d14` with a 32 px grid | JetBrains Mono; eyebrow gets a `// ` prefix |

Adding a page to an environment takes one line: add its tab id to `EDITORIAL` or `TECH` in `App.tsx`.

**Gotcha.** Alias variables such as `--dim` or `--muted` are computed where they are declared. They are therefore re-declared inside `[data-env]`; without that they would keep the dark values computed at `:root`. A new alias belongs in both places.

## 3. Colour tokens

| Token | Cinema | Editorial | Tech | Use |
|---|---|---|---|---|
| `--bg` | `#0a1623` | `#f4f1e8` | `#070d14` | canvas |
| `--surface` / `-2` / `-3` | `#101f31` / `#152840` / `#1b3350` | `#fbf9f3` / `#f0ebdf` / `#e6dfcd` | `#0b1520` / `#101d2b` / `#15283b` | panels, hover, selected |
| `--text` / `-2` / `-3` | `#f1f5f9` at 100 / 76 / 54 % | `#0b1220` at 100 / 72 / 52 % | as cinema | body, secondary, tertiary |
| `--hi` | `#fff` | `#0b1220` | `#fff` | highest-contrast text (headings). Use this instead of `#fff` |
| `--pri` / `--pri-ink` | white / navy | ink / cream | white / navy | primary button |
| `--cyan` | `#74c7e6` | `#1f7fa6` | `#74c7e6` | active, focus, links |
| `--teal` | `#5fc9b8` | `#23826f` | `#5fc9b8` | done, healthy, "from your site" |
| `--amber` | `#e3b45f` | `#a3700f` | `#e3b45f` | needs you, "fills a gap", approval gate |
| `--red` | `#e57f78` | `#b2453e` | `#e57f78` | failure, destructive |
| `--steel` | `#8fb4d6` | `#4f6f8f` | `#8fb4d6` | "suggestion", neutral data |

Accents are darkened in editorial so text keeps at least 4.5:1 contrast on cream.

**Idea origin colours.** These are the same everywhere (X-Ray, Ideas, Home, landing):

- teal = a real line from your site;
- amber = fills a gap;
- steel = a reasoned suggestion.

## 4. Type

| Role | Font | Size token |
|---|---|---|
| Display / page titles | Instrument Serif 400 | `clamp(48px, 6vw, 84px)` (Ideas, Create), `--t-3xl` 56 |
| Section titles | Instrument Serif 400 | `--t-xl` 28 → `--t-2xl` 40 |
| Body | Plus Jakarta Sans 400/500/600 | `--t-base` 14, `--t-md` 16 |
| Eyebrows, labels, timings, numbers | JetBrains Mono 400, uppercase, 0.1–0.12em tracking | `--t-xs` 11 |
| Tech page titles | JetBrains Mono 500, −0.04em | `clamp(36px, 4.4vw, 56px)` |

Numbers inside rings use mono, because Instrument Serif's "1" reads as "l".

## 5. Space, radius, motion

- **Spacing:** `--s1…--s7` = 4 / 8 / 12 / 16 / 24 / 32 / 48 px.
- **Content widths:** `--w-read` 720 px for prose, `--w-page` 1320 px for pages.
- **Radius:** 10 px for cards; 14–16 px for feature cards; 999 px for pills. Tech uses 6 px.
- **Motion:**
  - `--dur-1` 120 ms (hover), `--dur-2` 220 ms (state), `--dur-3` 420 ms (drawer, tile lift), `--dur-4` 800 ms (reveal);
  - `--ease-out` for everything; `--ease-spring` only for playful toys on the landing page;
  - one global `prefers-reduced-motion` rule turns transitions and animations off;
  - JavaScript scroll calls check `matchMedia('(prefers-reduced-motion: reduce)')` before smooth-scrolling.

## 6. Components added in v2

| Component | Where | Notes |
|---|---|---|
| `Avatar` | `xray/brand.tsx` | Crops the seven-face sprite `/site/assets/avatars.webp`; falls back to a letter. Optional teal ring while the teammate is busy |
| `Ring` | `xray/brand.tsx` | SVG progress ring for a real count (found / total). Never a score or prediction |
| `greeting()` | `xray/brand.tsx` | Time-of-day greeting for Home |
| Pipeline stepper `.pipe` | Create | Brief → Evidence → Ideas → Script → Critique → **Your approval** (amber gate) → Production → QA → Report. Scrolls the current step into view on phones |
| Next-action callout `.cs-next` | Create | One sentence on what happens next, with a jump link |
| Idea tile `.ig-tile` + drawer `.ig-drawer` | Ideas | Typographic cover (number, format, the evidence quote); the drawer shows why, the format, the origin and the evidence. Esc and the scrim close it |
| Basics matrix `.xl-cells` + evidence aside | X-Ray | A listbox of the 11 basics; missing cells are hatched amber |
| Section rail `.st-rail` | Settings | Highlights the section in view (IntersectionObserver); becomes tabs under 900 px |

## 7. Accessibility checklist (applied)

- Visible focus ring (`--cyan`) on every custom button: idea covers, rail items, filters.
- The drawer is `role="dialog" aria-modal="true"`, closes on Esc, and has a labelled close button.
- Filters use `role="tablist"` / `aria-selected`; the pipeline marks the current step with `aria-current="step"`.
- Status is never shown by colour alone: every colour comes with a word ("Fills a gap", "Needs your approval").
- No emoji used as icons in the redesigned screens. Icons are inline SVG.
