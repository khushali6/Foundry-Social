# Neon Future — Foundry design system

One visual language across the 3D office and every page.

| Token | Value | Use |
|---|---|---|
| Midnight Navy | `#090B18` | application ground, scene background |
| Deep Navy | `#17152D` (+ `#1D1A3A`, `#252148`) | panels, cards, drawers, modals |
| Electric Purple | `#762BFF` | primary actions, active navigation |
| Cyber Cyan | `#00D9FF` | interactive highlights: focus rings, links, active tab, selection, charts |
| Neon Violet | `#B34EFF` | secondary accents, card headers, secondary series |
| Status | good `#2EE6A6` · warn `#FFB84D` · bad `#FF5C7A` | statuses, charts |

Type: **Space Grotesk** (headings, numbers, brand), **Inter** (UI text), **JetBrains Mono** (IDs, tokens, captions, code). Fonts ship with the app (`@fontsource-variable/*`), no network needed.

Shape and depth: 16 px card radius (10–12 px controls, 22 px drawers/modals), restrained glass (blur 14–20 px, alpha ≈ .84 panels), one-pixel violet borders, a single soft glow reserved for primary actions and the active nav item. Motion: 150–300 ms ease-out; `prefers-reduced-motion` disables animation.

## Building blocks (`apps/web/src`)

* `neon.css` — tokens + every shared class (`.card`, `.stat`, `.btn(.primary|.danger|.ghost)`, `.tag`, `.tabs`, `.segmented`, `.list-item`, `.drawer`, `.modal`, `.toast`, `.state`, `.skeleton`, `.spinner`, `.rail`, HUD classes).
* `ui.tsx` — `Btn`, `Card`, `Field`, `Tag`, `Status`, `Progress`, `PageHeader`, `Modal` (focus-trapped by Esc/overlay, `role="dialog"`), `Empty` (illustrated empty / success / failure via `StateBox`), `Loading`, `Skeleton`.
* `charts.tsx` — dependency-free SVG `AreaChart`, `Sparkline`, `Ring`, `Donut`, `BarList` (all with `aria-label`s).
* `art.tsx` — custom assets: `Portrait` (vector face generated from an agent's real appearance settings) and the state illustrations (`workflow`, `approval`, `chart`, `memory`, `activity`, `trace`, `skill`, `lab`, `success`, `failure`, `search`).
* Navigation: a left rail (icons, expandable, keyboard reachable, `aria-current`) with 11 pages + Env; top bar with kill switch, status, owner.

## The 3D office

Perspective 3D scene (React Three Fiber): glass curtain wall and skyline with the FOUNDRY neon sign, dark polished floor with light seams, graphite desks with per-agent accent edges and live monitors, lounge, media wall showing the live mission, task board, holographic globe, soft shadows, bloom and SMAA (high quality) or a light mode. Six agents are 3D characters whose poses are chosen only from real backend status; each has a name card (portrait · name · role), a live caption (backend presence text), a status glyph and speech bubbles for real agent-to-agent messages. Labels scale with camera distance.

## Accessibility and performance

Visible cyan focus rings; semantic buttons/tabs/dialogs; reduced-motion support; WCAG-AA contrast for body text on panels; rendering pauses when the tab is hidden; Light mode removes shadows/bloom/AA.
