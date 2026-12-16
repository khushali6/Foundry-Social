# Characters

Foundry keeps its existing characters. This was the owner's decision during the Studio redesign: the team should look the same as in the product tour.

| Teammate | Role | 3D character in the office | Portrait |
|---|---|---|---|
| Mira | Creative director | Rocketbox `Female_Adult_01` | `avatars-flat.webp`, frame 1 |
| Noah | Researcher | Rocketbox `Male_Adult_08` | frame 2 |
| Ava | Critic and QA | Rocketbox `Female_Adult_03` | frame 3 |
| Leo | Production | Rocketbox `Male_Adult_02` | frame 4 |

- **3D characters** live in `apps/web/public/assets/models/`, are cast in `apps/web/src/office/models.tsx` and animated by `apps/web/src/office/Character.tsx`. Licences are in `apps/web/public/assets/LICENSES.md`.
- **Portraits** are the flat sprite `apps/web/public/site/assets/avatars-flat.webp`, drawn by `scripts/assets/flat-avatars.py`. The app reads them through `Avatar` in `apps/web/src/xray/brand.tsx`, and the landing page reads them through its `.av` class.
- **Landing page office stills** (`apps/web/public/site/assets/landing/office-*.webp`) are captured from the running app with the demo brand, between tasks. To refresh them, open My AI Team, hide the overlays, and capture the canvas once for the overview and once per teammate after selecting them in the sidebar team strip.

A set of stylised replacement characters was prototyped for the landing page during the redesign. It was removed before release so that one set of characters appears everywhere.
