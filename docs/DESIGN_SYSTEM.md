# Foundry design system (v7, Studio)

Foundry uses one light design system on every route: the app, the landing page (`/site/`) and the sign-in page.

The look is warm ivory paper, deep navy ink and two quiet accents: sky for evidence and progress, and mint for done. Headlines are set in a serif with real character. The four teammates each own one colour. There are no purple gradients, glass panels, blobs or decorative motion.

**One source of truth.** The `:root` block at the top of `apps/web/src/styles.css` holds the tokens, and every component reads the semantic roles defined there. The landing page (`apps/web/public/site/index.html`) is a standalone file, so it repeats the same values in its own `:root`.

## 1. Principles

1. **Evidence before decoration.** A visual shows something real. There are no invented metrics, logos, testimonials or results. Demo data is labelled as demo.
2. **Your approval is a visible gate.** In Create and on the landing page's workflow, the approval step is drawn differently (amber frame) and nothing after it lights until the owner approves.
3. **The office reflects real events.** Character status, station activity and the sidebar team strip read presence from the runtime. Nothing is animated to pretend work is happening.
4. **One accent per job.** Navy is the action colour. Sky marks evidence, selection and progress. Mint marks done. Amber means "needs you". Coral is reserved for problems.
5. **Calm motion.** Opacity, colour and transform only, eased with `cubic-bezier(.22,1,.36,1)`. All motion is off under `prefers-reduced-motion`.

## 2. Colour

| Token | Value | Role |
|---|---|---|
| `--ivory` | `#f7f5ef` | Page canvas, sidebar, top bar (`--bg`) |
| `--ivory-2` | `#efece3` | Quiet surfaces, selected rows (`--surface-2`) |
| `--paper` | `#fffdf8` | Cards, menus, dialogs, inputs (`--surface`) |
| `--navy` | `#0a1623` | Headings, primary buttons, logo mark (`--hi`, `--pri`) |
| `--navy-2` | `#1b2a3a` | Primary hover |
| `--sky` | `#74c7e6` | Noah, evidence highlights, chart series |
| `--sky-ink` | `#1d6f91` | Active, selected, in progress, focus ring, links (`--cyan`, `--focus`) |
| `--sky-wash` | `#e3f3f9` | Info callouts, the active nav pill |
| `--mint-fill` | `#5fc9b8` | Ava, "done" dots |
| `--mint-ink` | `#1b7a6c` | Success text (`--teal`) |
| `--apricot` | `#f1b28f` | Mira |
| `--sun` | `#f2cf6b` | Leo |
| `--coral` | `#e5674f` | Problem dots, the production playhead |

Status text uses darker tones so it passes WCAG AA on ivory and paper: success `#1b7a6c`, warning `#96600f`, failure `#b23a26`.

**Teammate colours** (`--mira`, `--noah`, `--ava`, `--leo`, and `TEAM_COLOR` in `apps/web/src/xray/brand.tsx`) appear only as small accents: the portrait ring, a status dot, a list marker.

Older panels read legacy aliases (`--gold`, `--cream`, `--royal-signal` and others). All of them resolve to Studio values.

## 3. Type

| Family | Package | Use |
|---|---|---|
| **Instrument Serif** 400 | `@fontsource/instrument-serif` | Page `h1`, landing headlines, project and brand titles, quotes |
| **Plus Jakarta Sans** (variable) | `@fontsource-variable/plus-jakarta-sans` | All interface text |
| **JetBrains Mono** (variable) | `@fontsource-variable/jetbrains-mono` | Timecodes, token and cost figures, URLs, IDs |

All three are bundled with the app. The landing page self-hosts the same fonts from `site/assets/fonts/`, with their OFL licences beside them, so neither makes font requests to a third party.

- Page `h1`: Instrument Serif 44 px, line-height 1.04.
- Landing display: Instrument Serif, `clamp(52px, 7.4vw, 112px)`. A second line in `--ink-3` replaces italic emphasis.
- Labels are sentence case (`small.lbl`, 12 px, weight 600). All-caps tracked labels are not used.
- Body text is never smaller than 14 px.

## 4. Shape, space, motion

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 8px | Inner rows, tags |
| `--radius-ctl` / `--radius-input` | 10px | Buttons, inputs |
| `--radius` | 12px | Cards |
| `--radius-lg` | 14px | Large panels |
| `--radius-hero` | 18px | Hero panels |

Spacing steps: 4, 8, 12, 16, 24, 32, 48 px. Durations: 140, 200, 320, 420 ms.

## 5. Shell

- **Logo mark:** a navy rounded square with the ivory starburst glyph.
- **Sidebar:** ivory. The active item is a sky-wash pill with navy text. Below the main tabs, the **team strip** lists Mira, Noah, Ava and Leo with their portrait and live presence (from `useStore().presence`). Clicking one opens My AI Team and focuses that teammate.
- **Top bar:** breadcrumb, brand selector, ⌘K search, approvals bell, model status, workspace menu.

## 6. Components

| Component | Rule |
|---|---|
| `.btn` | Paper fill, 1 px line, 10 px radius, weight 500 |
| `.btn.primary` | Navy fill, ivory text; navy-2 on hover |
| `.btn.danger` | Red text and border |
| Inputs | Paper, `--input-line` border; focus shows a sky-ink ring |
| Cards | Paper, 12 px radius, hairline border, a 1 px shadow |
| Tags | Pills tinted from their colour |
| Avatars | The portraits in `site/assets/team-portraits.webp`, rendered from the 3D team (`Avatar` in `xray/brand.tsx`) |

## 7. The office

The 3D office (`apps/web/src/office`) keeps its existing characters: the Rocketbox people cast as Mira, Noah, Ava and Leo. Their HUD, labels and panels use the Studio tokens. Each teammate also has a role station (`Stations.tsx`): Mira's moodboard, Noah's research wall, Ava's review stand and Leo's camera and edit desk. A station animates only while that teammate's real presence is busy.

## 8. Accessibility

- Body and heading text on ivory is above 10:1. Sky-ink text is above 4.5:1 on ivory and paper.
- A 2 px sky-ink `:focus-visible` outline on every interactive element.
- Every route was checked at 1440 px with no horizontal scroll. The landing page was also checked at 390 px and with JavaScript off.
- Reduced motion turns off all animation, including the office station loops and the landing page's scan and timeline.
- SVG icons only. Decorative art is `aria-hidden`.
- Automated audit: axe-core (WCAG 2.0/2.1 A and AA) reports 0 violations on the landing page, the sign-in page and 18 app pages; see `docs/redesign/UI_INVENTORY.md`. The 3D canvas and screen-reader wording are not covered by it.

## v10 system (product refinement)

The final values live in the "v10 system" block at the end of `apps/web/src/styles.css`. Page-level blocks above it add layout only.

- **Colour**: navy `#0A1623` (text, primary buttons, current state), canvas `#F5F3ED`, sky `#74C7E6`, mint `#5FC9B8`. Amber ink marks "needs you"; mint ink marks found or done. No gradients.
- **Type**: Instrument Serif only for the page title (40px, 32px on phones). Plus Jakarta Sans everywhere else: section 17/600, card 15/600, body 14, small 13, caption 12. JetBrains Mono for figures, formats, times and model names.
- **Spacing**: 4, 8, 12, 16, 20, 24, 32, 40. Page header to content 28; section to section 36–40.
- **Surfaces**: one card style (radius 12, 1px line, no shadow). Lists and checklists are rows with dividers, not cards in cards. Quotes from a brand's site use one style: a 2–3px mint rule on the left.
- **Status**: a dot plus a word. Live states no longer pulse; nothing on screen moves unless work is happening.
- **Navigation**: desktop sidebar plus a breadcrumb ("All tools / Page") for pages outside the main menu. Phones get a bottom tab bar (Home, Ideas, Create, Team, More) with a pending-approvals badge on More.
- **Phones**: tables inside cards scroll sideways instead of squeezing columns; primary actions go full width; filters are hidden until there is something to filter.
- **My AI Team**: the 3D office sits beside one docked workspace panel (current work and controls, each teammate's real status, task and approvals, live activity, totals). Camera controls are a single toolbar on the scene. On phones the panel follows the scene, and without the 3D scene the stage is a short strip.
- **Accessibility**: axe-core (WCAG 2.0/2.1 A and AA) reports 0 violations on 28 app pages, including My AI Team.
