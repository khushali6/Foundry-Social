# Foundry design system (v3)

One navy product, many rooms. v3 follows the reference board: a dark navy application shell everywhere, cream surfaces only for selected editorial content, teal and sky-blue for interaction, and the same sidebar, top bar, spacing and type on every page. Each page can have its own layout (a lab, a gallery, a studio, an office, a control room) but never its own palette. Every token lives in `apps/web/src/styles.css` (`:root` and the `[data-env=…]` blocks). The landing page, `apps/web/public/site/index.html`, is a standalone file that repeats the same values in its own `:root`, so it never depends on the app bundle.

## 1. Principles

1. **Evidence before decoration.** A visual is only there if it shows something real: a quote from the site, a count, a status. No invented metrics, logos or testimonials.
2. **One clear next move per screen.** Home, Create and the X-Ray each lead with a single primary action.
3. **Your approval is a visible gate.** Approval steps always use amber, so nothing that costs money or posts in public looks routine.
4. **Calm by default, motion on purpose.** Animation is for state changes (drawer, step, ring) and is turned off under `prefers-reduced-motion`.
5. **Demo data is labelled.** Demo brands show "(demo)" in their name, the X-Ray demo banner, and "Example · demo brand" on the landing page.

## 2. Rooms (environments)

The canvas (`<main id="canvas">`) gets `data-env` from `envOf(tab)` in `App.tsx`. An environment changes **only the depth of the navy and the canvas light**, never the identity. The sidebar, top bar and modals sit outside the canvas and never change.

| Environment | Pages | Feel | Canvas |
|---|---|---|---|
| `cinema` (default) | Home, Brand X-Ray, My AI Team, Brands, Research | Night-sky navy, soft light from the top right | `#0a1623` + cyan/amber glow |
| `editorial` ("studio") | Ideas, Create, Approvals, Library, Drafts, Calendar, Campaigns, Reports, Brand Profile, Brand taste | Same navy, warmer amber light, deeper card shadows. Content you will publish sits on `.paper` | `#0b1726` + amber glow |
| `tech` ("control room") | All tools, Settings, AI (advanced), Connections, Traces, Harness Lab, Evals, Prompt lab, Memory, Activity, Skills, Team settings, Improvement, All settings | Darker navy with a faint 32 px grid; eyebrow gets a `// ` prefix | `#070d14` + grid |

v2 used a cream canvas for the editorial pages. The board showed that this made Ideas look like a different product from Home, so v3 removes it. **Cream is now a surface, not a room.**

Adding a page to a room takes one line: add its tab id to `EDITORIAL` or `TECH` in `App.tsx`.

**Gotcha.** Alias variables such as `--dim` or `--muted` are computed where they are declared. They are therefore re-declared inside `[data-env]` and `.paper`; without that they keep the values computed at `:root`. A new alias belongs in every such block.

### The `.paper` surface

Use `className="paper"` on a card that holds **content the user will publish or sign off**: today, the Create script (`.paper.cs-script`) and the script card on the landing page. `.paper` redefines the colour variables locally (ink text, darkened accents, light inputs), so any component inside it works without changes. Don't use it for navigation, settings or status: those stay navy.

## 3. Colour tokens

Brand identity: deep navy `#0A1623`, surface `#122638`, sky blue `#74C7E6`, mint `#5FC9B8`.

| Token | Cinema | Studio (editorial) | Control room (tech) | `.paper` | Use |
|---|---|---|---|---|---|
| `--bg` | `#0a1623` | `#0b1726` | `#070d14` | `#f4efe6` | canvas / paper |
| `--surface` / `-2` / `-3` | `#101f31` / `#152840` / `#1b3350` | `#11233a` / `#172c47` / `#1d3654` | `#0b1520` / `#101d2b` / `#15283b` | `#fbf8f1` / `#f0eadc` / `#e6dfcd` | panels, hover, selected |
| `--text` / `-2` / `-3` | `#f1f5f9` at 100 / 76 / 54 % | as cinema | as cinema | `#0b1220` at 100 / 74 / 52 % | body, secondary, tertiary |
| `--hi` | `#fff` | `#fff` | `#fff` | `#0b1220` | headings. Use this instead of `#fff` |
| `--pri` / `--pri-ink` | white / navy | white / navy | white / navy | ink / cream | primary button |
| `--cyan` | `#74c7e6` | `#74c7e6` | `#74c7e6` | `#1f7fa6` | active, focus, links |
| `--teal` | `#5fc9b8` | `#5fc9b8` | `#5fc9b8` | `#23826f` | done, healthy, "from your site" |
| `--amber` | `#e3b45f` | `#e3b45f` | `#e3b45f` | `#a3700f` | needs you, "fills a gap", approval gate |
| `--red` | `#e57f78` | `#e57f78` | `#e57f78` | `#b2453e` | failure, destructive |

Accents are darkened only on `.paper`, so text keeps at least 4.5:1 contrast on cream.

**Idea origin colours.** These are the same everywhere (X-Ray, Ideas, Home, landing):

- teal = a real line from your site;
- amber = fills a gap;
- steel `#8fb4d6` = a reasoned suggestion.

**Teammate colours** (`TEAM_COLOR` in `xray/brand.tsx`) are for small accents only, such as avatar rings and the roster's selected border: Mira `#b9a6f2`, Noah `#74c7e6`, Nia `#e88fb4`, Bobo `#e3b45f`, Ava `#5fc9b8`, Leo `#7fa6ee`, Pip `#f2a76a`.

## 4. Type

| Role | Font | Size token |
|---|---|---|
| Display / page titles | Instrument Serif 400 | `clamp(48px, 6vw, 84px)` (Ideas, Create, All tools); `clamp(44px, 4.6vw, 64px)` for the other studio pages; 40 px elsewhere |
| Section titles | Instrument Serif 400 | `--t-xl` 28 → `--t-2xl` 40 |
| Body | Plus Jakarta Sans 400/500/600 | `--t-base` 14, `--t-md` 16 |
| Eyebrows, labels, timings, numbers | JetBrains Mono 400, uppercase, 0.1–0.12em tracking | `--t-xs` 11 |

Numbers inside rings use mono, because Instrument Serif's "1" reads as "l".

## 5. Space, radius, motion

- **Spacing:** `--s1…--s7` = 4 / 8 / 12 / 16 / 24 / 32 / 48 px.
- **Content widths:** `--w-read` 720 px for prose, `--w-page` 1320 px for pages.
- **Radius:** 10 px for cards; 14–18 px for feature cards and HUD panels; 999 px for pills. The same in every room (v2 used 6 px in tech; v3 drops that so cards look alike everywhere).
- **Motion:**
  - `--dur-1` 120 ms (hover), `--dur-2` 220 ms (state), `--dur-3` 420 ms (drawer, tile lift), `--dur-4` 800 ms (reveal);
  - `--ease-out` for everything; `--ease-spring` only for playful toys on the landing page;
  - one global `prefers-reduced-motion` rule turns transitions and animations off;
  - JavaScript scroll calls check `matchMedia('(prefers-reduced-motion: reduce)')` before smooth-scrolling.

## 6. Components (v2 and v3)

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
| All tools directory `.tl-*` (v3) | All tools (`xray/ToolsView.tsx`) | Every page grouped into Content, Research, Brand, Setup and Advanced, with a search across all of them. Opened from the sidebar's "Show all tools" in simple view, or from **All tools** at the bottom of the sidebar |
| Team roster `.hud-roster` / `.rs` (v3) | My AI Team | One chip per teammate: face, name, live status or current caption from the store (`presence`). Click to open the agent inspector (`AgentPanel`), click again to close. Busy teammates get a pulsing status dot (off under reduced motion) |
| Office dock `.office-dock` (v3) | My AI Team | Run / Pause / Resume / Stop, focus, camera, labels and effects, above the roster. Moves left when the inspector is open; hidden on phones while the inspector covers the screen |
| Approvals tabs `.ap-tabs` (v3) | Approvals | Pending / Approved / History with real counts. Pending keeps the full approval cards and every decision button |
| `.paper` (v3) | Create script, landing script card | See §2 |

## 7. Accessibility checklist (applied)

- Visible focus ring (`--cyan`) on every custom button: idea covers, rail items, filters.
- The drawer is `role="dialog" aria-modal="true"`, closes on Esc, and has a labelled close button.
- Filters use `role="tablist"` / `aria-selected`; the pipeline marks the current step with `aria-current="step"`.
- Status is never shown by colour alone: every colour comes with a word ("Fills a gap", "Needs your approval").
- No emoji used as icons in the redesigned screens. Icons are inline SVG.
- The roster chips are `<button aria-pressed>` inside a labelled `<nav>`; their `title` gives name, role, status and caption, because the caption is hidden on narrow screens.
