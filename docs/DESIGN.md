# Foundry design history — "Sunset Glass" (superseded)

> **Superseded.** The current system is the v5 light system in `docs/DESIGN_SYSTEM.md` (cream, Inter only, gold CTA, no glass). This file is kept for its asset licences and as history.

Replaces the earlier Neon Future palette. One warm, cinematic language across the 3D office and every page.

| Token | Value | Use |
|---|---|---|
| Glass | `rgba(20,34,56,.52)` + `blur(26px) saturate(1.2)`, 1 px `rgba(255,255,255,.16)` border | every panel, card, sidebar, footer |
| Text | `#fff`, muted `rgba(255,255,255,.7)`, dim `.5` | all type on glass |
| Action | white button, black label (hover `#eef2f3`, lifts 1.5 px) | primary actions |
| Progress / info | `#4fd8e8 → #5aa8ff` | progress bars, rings, focus |
| Warm accent | `#ffb36b` | card header marks, secondary chart series |
| Status | good `#5be3a8` · warn `#ffc15e` · bad `#ff7a8c` · pending badge `#f2a43a` | statuses |

Type: **Instrument Serif** for display (brand, page titles, hero; italic for the tagline), **Plus Jakarta Sans** for everything else; mono only for IDs/tokens. Fonts are bundled (`@fontsource`), no network needed.

Layout: left glass sidebar (brand + 14 destinations, collapsible, active item lit, approvals badge), status cluster top right, and on Home: hero (“Foundry — A living office for autonomous AI. Plan. Execute. Improve.” + Start New Mission), Live Activity (real events), four glass cards — Current Mission, Team Performance (success rate, avg time, tokens, est. cost from the analytics API), Approvals (first pending request + Review), Quick Actions — and a footer. Other pages sit on frosted glass over the blurred scene.

Scene: perspective 3D office facing a glass wall, with a painted dusk panorama (sun glow, snow-capped range, layered lit skyline) as the backdrop behind the transparent canvas; wooden desks, light polished floor, plants, lounge, TV and task board (live data); six 3D characters whose poses, name cards (role badge · name · live caption) and speech bubbles come only from real backend state. Effects (shadows, bloom, SMAA) can be switched to Light mode.

Components: `theme.css` (tokens + all shared classes), `ui.tsx` (Btn, Card, Modal, Empty/Loading/StateBox, PageHeader…), `charts.tsx` (AreaChart, Ring, Donut, BarList, Sparkline), `art.tsx` (vector Portrait + state illustrations). Accessibility: visible white focus rings, semantic buttons/dialogs/tabs, reduced-motion support.

## 3D assets
All models are CC0 GLB files listed in `apps/web/public/assets/LICENSES.md` (with a SHA-256 manifest). Add a model by copying the GLB into the matching folder, adding a row to `LICENSES.md`, and regenerating `manifest.json`. Never add assets that need attribution-restricted or paid licences.
