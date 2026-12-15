# Foundry design system (v6, Relate light)

Foundry uses one fully light design system on every route: the app, the landing page (`/site/`) and the sign-in page (`/login.html`).

The look is a snow canvas with white cards and near-black ink type. There is **one saturated accent, Royal Signal `#145aff`**, used for links, the active state, the logo mark and one highlighted word in a headline. It follows the "Relate" style reference. There is no dark sidebar, dark footer or dark mode.

**One source of truth.** The `:root` block at the top of `apps/web/src/styles.css` holds the tokens, and every component reads the semantic roles defined there. The landing page (`apps/web/public/site/index.html`) and the sign-in page (`apps/web/public/login.html`) are standalone files, so they repeat the same values in their own `:root`.

## 1. Principles

1. **One accent per surface.** Royal Signal marks what is active or clickable. Status colours appear only as small dots, tags and text.
2. **Outline, not fill.** The primary action is a ghost-outline pill: snow fill, blue text and a 1 px blue border. Heavy filled buttons are not used.
3. **Evidence before decoration.** A visual shows something real. There are no invented metrics, logos or testimonials, and demo data is labelled "(demo)".
4. **Your approval is a visible gate.** In Create, approval and spend are always on screen. The approval card has a blue frame and a soft blue glow.
5. **Calm motion.** Only `ease` timing, and only colour, opacity and shadow change. There is no bounce, parallax or scale. All motion is off under `prefers-reduced-motion`.

## 2. Colour

### Palette

| Token | Value | Role |
|---|---|---|
| `--snow` | `#fcfcfc` | Page canvas, sidebar, top bar |
| `--wash` | `#f0f4fe` | Lavender wash: the active nav pill, selected rows, callouts, hover on primary buttons |
| `--white` | `#ffffff` | Cards, menus, dialogs, inputs |
| `--midnight-ink` | `#020520` | Headings (`--hi`) |
| `--graphite` | `#14141e` | Body text (`--text`) |
| `--slate` | `#374151` | Secondary text (`--text-2`) |
| `--ash` | `#6b7280` | Helper text and captions (`--text-3`) |
| `--stone` | `#e2e8f0` | Dividers and borders (`--line`) |
| `--fog` | `#f1f5f9` | Quiet surfaces: segmented controls, the video letterbox, disabled states |
| `--royal-signal` | `#145aff` | **The accent.** Links, active state, primary pill, logo mark, one headline word |
| `--cobalt` | `#3b82f6` | "In progress" status dot, a secondary data series |
| `--mint` | `#16ca2e` | "Done / healthy" status dot |
| `--amber-dot` | `#ffa64d` | "Waiting / needs you" status dot |
| `--coral` | `#f26052` | "Problem" status dot |
| `--azure` | `#0099ff` | Focus ring (`--focus`) |

### Status text

Mint, amber and coral are too light to read as text on white. Text therefore uses darker shades of the same hues. Each passes WCAG AA (4.5:1) on snow, wash and white.

| Role | Value | Ratio on snow |
|---|---|---|
| `--teal` (success) | `#0f7a24` | 5.3 |
| `--amber` (warning, needs you) | `#a35a00` | 5.1 |
| `--red` (failure, destructive) | `#c23526` | 5.3 |

Status **dots** are 6 px and use the four raw colours. The office presence colours are in `apps/web/src/office/status.ts`.

### Semantic roles

Components never use palette names directly. They read these roles:

- `--bg` snow
- `--bg-side` snow
- `--surface` white
- `--surface-2` wash
- `--surface-3` fog
- `--input` white
- `--line` stone
- `--line-2` `#d6deea`
- `--text` graphite
- `--text-2` slate
- `--text-3` ash
- `--hi` midnight ink
- `--pri` Royal Signal
- `--cyan` Royal Signal: active, selected or in progress. The name is left over from an old system.
- `--focus` azure

Older panels read legacy aliases such as `--gold`, `--cream`, `--washed-black`, `--panel` and `--muted`. All of them now resolve to Relate values, so an old rule cannot bring back gold or a dark fill.

### Gradients and shadows

**Gradients** have two stops only, and appear in three places: the hero band, the "your turn" callout and the idea covers.

- `--band`: `linear-gradient(135deg, rgba(20,90,255,.1), rgba(182,203,253,.4))`.
- The amber variant, for "needs you", uses `rgba(255,166,77,…)`.

**Shadows:**

| Token | Value | Use |
|---|---|---|
| `--shadow-sm` | `rgba(0,0,0,.1) 0 0 4px -2px` | Small lift |
| `--shadow-card` | the three-layer feature-card stack | Cards, tiles, the selected segmented button |
| `--shadow-glow` | `rgba(20,90,255,.1) 0 0 100px -28px` | Primary-button hover, the approval card, idea-tile hover |
| `--shadow-pop` | card + sm | Menus, dialogs, toasts |

### Charts, graph and 3D

- **Charts and tags:** status colours come from the darkened text tones above, and series use Royal Signal and cobalt.
- **Knowledge graph:** type colours come from the palette.
- **The 3D office:** a bright daytime scene. Its materials and lighting are unchanged in v6. The HUD, labels and badges around it use the Relate tokens. Agent badges:
  - Mira: Royal Signal
  - Noah: cobalt
  - Ava: mint
  - Leo: amber

## 3. Type

**Fonts.**
- **Inter** (`@fontsource-variable/inter`) for everything, in weights **400, 500 and 600 only**. No rule uses 700 or heavier.
- **Roboto Mono** (`@fontsource-variable/roboto-mono`) for numeric and technical accents (`.mono`, `--font-mono`): eyebrows, key figures, counts, token and cost columns.
- Both fonts are bundled, so the app makes no font requests to Google.
- The landing page loads Inter from `site/assets/fonts/`.
- The sign-in page loads Inter 400/500/600 from Google Fonts.

| Level | Size / weight / tracking | Use |
|---|---|---|
| Display | 56–80 / 600 / −0.027 to −0.037em, line-height 1.05 | Landing headline |
| Heading | 40 / 600 / −1.48px | Page `h1` |
| Section | 32 / 600 / −0.03em | Project title, new-project heading |
| Subheading | 20 / 600 | Card and section titles |
| Card title | 16 / 600 | `.card-h h3` |
| Body | 14–16 / 400, line-height 1.43–1.63 | Reading text and UI |
| Caption | 12 / 500, Roboto Mono, uppercase | Eyebrows and labels |

Body text is never smaller than 14 px. 12 px is used only for captions, eyebrows and table metadata.

## 4. Shape, space, motion

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 8px | Inner cards, list rows, key-figure strips, run-log tiles |
| `--radius` | 16px | Outer cards, the pipeline card, banners, the new-project panel |
| `--radius-lg` | 24px | Dialogs |
| `--radius-hero` | 32px | Hero panels (the Home next step, the X-Ray hero) |
| `--radius-input` | 12px | Inputs, selects, textareas |
| `--radius-pill` | 9999px | Buttons, tags, chips, nav items, segmented controls |
| `--w-page` | 1200px | Content width |

- **Corners:** no surface has a 0 px corner. The minimum is 4 px.
- **Density:** compact, with 8–12 px gaps inside components and spacing steps of 4, 8, 12, 16, 24, 32 and 48 px.
- **Motion:** `--ease` is `ease`, with durations of 120, 200, 320 and 600 ms. Only colour, opacity and shadow transition. Entrance animations fade without movement.

## 5. Shell

- **Logo mark:** a rounded square in Royal Signal with the white starburst glyph. It is the same in the app sidebar (`Logo` in `apps/web/src/icons.tsx`), on the landing page and on the sign-in page.
- **Sidebar:** snow, separated by a stone hairline.
  - Items are 14–15 px at weight 500.
  - Hover and the active item use a wash pill with Royal Signal text and icon.
  - Count badges are Royal Signal with white Roboto Mono numerals.
  - The collapsed tooltip is a white card with a shadow.
- **Top bar:** snow, with the breadcrumb, brand selector, ⌘K search, approvals bell, model status pill and workspace menu.
- **Overlays:**
  - Menus, dialogs and toasts are white, with stone borders and `--shadow-pop`.
  - The modal scrim is ink at 24% opacity.

## 6. Components

| Component | Rule |
|---|---|
| `.btn` | Pill, white fill, 1 px stone border, weight 500. Hover turns the border and text Royal Signal |
| `.btn.primary` | Ghost-outline pill: snow fill, Royal Signal text and border, weight 600. Hover adds a wash fill and the blue glow |
| `.btn.ghost` | No border. Hover adds a wash fill and Royal Signal text |
| `.btn.danger` | Darkened coral border and text; a light coral tint on hover |
| Inputs | White, 1 px stone border, 12 px radius. Focus shows an azure border and a 3 px azure ring |
| Cards | White, 16 px radius, stone border, `--shadow-card` |
| Tabs | The active tab has Royal Signal text and a 2 px underline |
| Segmented | A fog track; the selected button is a white pill with Royal Signal text and a card shadow |
| Tags | Pills tinted from their colour at 14% |
| Banners | Wash with a blue hairline (info); amber, coral and mint tints for warn, bad and ok |
| Links | Royal Signal with no underline; underlined on hover. Browser-default link blue is never used |
| Pipeline (`.pipe`) | Done steps are dark-green discs, the current step has a blue ring, and the approval gate has an amber ring |
| "Your turn" callout | The `--band` gradient with a blue hairline. The amber band version is used when the owner must act |
| Idea covers | `--band` for "from your site", an amber tint for "fills a gap", fog to wash for "suggestion" |
| Run log | Key figures (Roboto Mono numbers), a per-step table, a media table and 8 px "Limits that applied" tiles |

## 7. Accessibility

- **Contrast:**
  - Body and heading text is at least 10:1.
  - Royal Signal text is 5.2:1 on snow, 4.85:1 on wash, and white on Royal Signal is 5.3:1.
  - Status text passes AA (section 2).
  - Ash helper text is 4.7:1 on snow but **4.4:1 on wash**, just under AA for small text. Avoid ash text on wash surfaces.
- **Focus:** a 2 px azure `:focus-visible` outline on every interactive element. Inputs also get an azure ring.
- **Narrow screens:** checked at 390 px on every main route. The page never scrolls horizontally.
- **Reduced motion:** turns off all animation.
- **Icons:** SVG icons only, with no emoji as icons. Decorative art is `aria-hidden`.
- **Not run:** no automated axe audit has been run yet.
