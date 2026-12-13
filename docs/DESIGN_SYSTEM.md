# Foundry design system (v5, light)

Foundry has one light design system on every route: warm cream paper, white and pearl cards, washed-black type, gold for the primary action, and ultramarine kept for rare emphasis. Contractbook is the only visual reference. The old dark navy system (v1 to v4) and its "rooms" (`data-env` cinema, editorial, tech, cream) are gone. They were deleted, not overridden.

**One source of truth:** the `:root` block at the top of `apps/web/src/styles.css`. Every component reads the semantic roles defined there. The standalone landing page, `apps/web/public/site/index.html`, repeats the same values in its own `:root`, so it never depends on the app bundle.

## 1. Principles

1. **Evidence before decoration.** A visual is only there if it shows something real, such as a quote from the site, a count or a status. Foundry shows no invented metrics, logos or testimonials.
2. **One clear next move per screen.** Home, Create and the X-Ray each lead with a single primary action, and it is the only gold button in view.
3. **Your approval is a visible gate.** Approval and spend are always on screen in Create, and nothing that costs money or posts in public looks routine.
4. **Flat and calm.** There are no shadows, glows, glassmorphism or gradients on ordinary surfaces. Depth comes from cream / pearl / white layering and 1 px borders.
5. **Motion on purpose.** Animation is used only for state changes (drawer, step, ring), and it is off under `prefers-reduced-motion`.
6. **Demo data is labelled.** Demo brands show "(demo)" in their name, the X-Ray has a demo banner, and the landing says "Example · demo brand".

## 2. Colour

### Palette

| Token | Value | Role |
|---|---|---|
| `--cream` | `#f0f0ec` | Page background, about 70% of every screen |
| `--pearl` | `#f7f7f3` | Sidebar, secondary cards |
| `--white` | `#ffffff` | Primary cards, hero panels, menus, drawers |
| `--washed-black` | `#1a1a1a` | Text, outlines, active and selected state |
| `--ink-2` | `#222222` | Button hover |
| `--charcoal` | `#4d4d4d` | Secondary text |
| `--dim-text` | `#6d6868` | Tertiary text, captions |
| `--smoke` | `#d4d4d0` | Strong borders |
| `--concrete` | `#eaeae6` | Hairlines, the active sidebar pill |
| `--gold` | `#ffba09` | **Primary CTA** (ink text, ink border); hover `#ffc83a` |
| `--ultramarine` | `#1009f6` | **Rare emphasis only**: focus ring, the Create "your turn" callout, one phrase in the landing headline. Never a background or default accent |
| `--forest` | `#304801` | Success, done, "from your site" |
| `--tangerine` | `#ff3b09` | Illustration accent only (too bright for text) |
| `--royal` | `#505cf9` | Chart series, Ava |
| `--sky` | `#add3e5` | Pastel category: from your site |
| `--thistle` | `#e3c7de` | Pastel category: fills a gap |
| `--mint` | `#00e9a7` | Illustration accent; its tint `#c9f5e6` marks "suggestion" cards |

### Semantic roles

Components never use palette names directly. They read these roles:

- `--bg` cream
- `--surface` white
- `--surface-2` pearl
- `--surface-3` concrete
- `--line` concrete
- `--line-2` smoke
- `--input-line` `#b3b3b3`
- `--text` washed black
- `--text-2` charcoal
- `--text-3` dim
- `--pri` gold
- `--focus` ultramarine
- `--cyan` washed black: the active, selected or in-progress state. The name is left over from the old system.
- `--teal` forest: success
- `--amber` `#8a5a00`: warning or "needs you", in a shade that is readable as text
- `--red` `#c4320a`: failure or destructive actions

Older panels still read legacy aliases such as `--panel`, `--muted`, `--good` and `--warn`. All of them resolve to the roles above, so they cannot bring a dark colour back.

### Not allowed

The system does not allow:

- navy or dark backgrounds;
- a dark sidebar or top bar;
- teal as the primary colour;
- gradients on cards, panels or pages;
- box shadows, glow or `backdrop-filter`.

Three exceptions are intentional:

- the loading `.skeleton` shimmer;
- the Instagram platform badge, which uses Instagram's own gradient;
- `0 0 0 Npx` rings that act as borders.

### Charts and 3D

- **Charts:** series use ink, royal, forest, `#8a5a00` and `#c4320a`. Grid lines are ink at low alpha.
- **Knowledge graph:** type colours come from the palette.
- **The 3D office (My AI Team)** is a bright daytime studio:
  - light floor, walls and desks;
  - white monitors and boards with Inter text;
  - a flat pastel daytime panorama behind the windows;
  - neutral daylight with cream fog;
  - a gold sofa.

## 3. Type

The app uses Inter only (`@fontsource-variable/inter`, bundled). The landing page loads its own copy from `site/assets/fonts/`, with the OFL licence. There is no serif and no second display face. Raw code and JSON blocks use the system monospace stack (`--font-code`).

| Level | Size / weight | Use |
|---|---|---|
| Hero | 48 / 700 | Landing headline (scales down on phones) |
| Page | 40 / 700 | Page `h1`, `clamp(32px, 4vw, 40px)` |
| Section | 32 / 700 | Section headings |
| Card | 25 / 700 | Card titles, the Home next-step title |
| Subheading | 20 / 700 | Sub-sections, the office mission card |
| Body | 16 / 400 | Reading text |
| Small | 14 / 400 | Default UI text |
| Caption | 11 / 600, uppercase, letter-spaced | Eyebrows and labels |

## 4. Shape, space, motion

| Token | Value | Use |
|---|---|---|
| `--radius-input` | 4px | Inputs, selects, textareas |
| `--radius-sm` | 12px | List rows, small tiles |
| `--radius` | 24px | Cards |
| `--radius-hero` | 40px | Hero panels (Home next step, X-Ray hero, documents) |
| `--radius-pill` | 999px | Buttons, chips, nav items, tabs, the brand selector |
| `--w-page` | 1200px | Content width (page container 1248px with gutters) |
| Section gap | about 120px | Landing sections |

- **Spacing steps:** 4, 8, 12, 16, 24, 32 and 48 px.
- **Motion:** the `--ease` curves with durations of 120, 220, 420 and 800 ms. All motion is disabled under reduced motion.

## 5. Shell

- **Sidebar:** pearl, light and collapsible.
  - The active item is a concrete pill with 600-weight ink text, with no bar marker.
  - Count badges are gold.
  - The collapsed tooltip is an ink pill with white text.
- **Sidebar groups:**
  - **Main:** Home, Brand X-Ray, Ideas, Create, Campaigns, Growth & Learnings, My AI Team.
  - **More tools:** collapsed by default. It holds:
    - research, library, analysis, the knowledge graph, calendar and reports;
    - the former power tools: Team settings, Missions, Campaign scoring, Skills & Teams, Harness Lab, Evaluations, Prompt lab, Traces, Improvement, Memory and Activity;
    - All tools.
  - **Advanced:** pinned at the bottom. It holds Settings, AI settings, Providers and Advanced configuration.
- **Top bar:** cream. It holds the breadcrumb, a pill brand selector, a pill search with ⌘K, the approvals bell, the model status pill and the workspace menu.
- **Overlays:** the command palette, menus, drawers, dialogs and toasts use white surfaces, 1 px concrete borders and no shadow.

## 6. Components

| Component | Rule |
|---|---|
| `.btn` | Pill, 1 px washed-black border, transparent fill, 600 weight. Hover inverts to an ink fill with white text |
| `.btn.primary` | Gold fill, ink border and text, 700 weight. One per view |
| `.btn.danger` | Red border and text |
| Inputs | 1 px `#b3b3b3` border, 4 px radius, ultramarine focus ring |
| Cards | White, 24 px radius, concrete border or none |
| Hero card | White, 40 px radius, 40–44 px padding, an `Illo` illustration at the bottom right |
| Tabs | Pills; the active tab has an ink border |
| Links | Ink with a `#b3b3b3` underline that turns ink on hover |
| Idea covers, X-Ray categories | Pastel blocks with ink text: sky = from your site, thistle = fills a gap, `#c9f5e6` = suggestion |
| `.paper`, `.doc` | Pearl or white sheets for content you will publish |
| Illustrations | `apps/web/src/illo.tsx`: flat geometric SVG from the palette (next, xray, ideas, create, team, growth, empty, settings), `aria-hidden` |
| Avatars | `/site/assets/avatars-flat.webp`, a 7-face sprite (Mira, Noah, Nia, Bobo, Ava, Leo, Pip) on pastel backgrounds |

## 7. Accessibility (applied)

- **Contrast:** text is washed black or charcoal on cream, pearl or white. Status text uses the darkened tones (`#8a5a00`, forest, `#c4320a`), never raw gold, mint or tangerine.
- **Focus:** a 2 px ultramarine `:focus-visible` outline on every interactive element.
- **Narrow screens:** at 390 px, the Settings section rail and the office toolbar scroll sideways inside their own strips. The page itself never scrolls horizontally.
- **Reduced motion:** turns off all animation, including the landing toys.
- **Icons and decoration:** icons are SVG, and no emoji are used as icons. Decorative art is `aria-hidden`.
- **Not run:** no automated axe audit has been run yet. Contrast was checked by eye.
