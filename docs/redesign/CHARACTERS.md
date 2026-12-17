# Characters

Foundry keeps its existing characters. This was the owner's decision during the Studio redesign: the team should look the same as in the product tour.

| Teammate | Role | 3D character in the office | Portrait |
|---|---|---|---|
| Mira | Creative director | Rocketbox `Female_Adult_01` | `team-portraits.webp`, frame 1 |
| Noah | Researcher | Rocketbox `Male_Adult_08` | frame 2 |
| Ava | Critic and QA | Rocketbox `Female_Adult_03` | frame 3 |
| Leo | Production | Rocketbox `Male_Adult_02` | frame 4 |

- **3D characters** live in `apps/web/public/assets/models/`, are cast in `apps/web/src/office/models.tsx` and animated by `apps/web/src/office/Character.tsx`. Licences are in `apps/web/public/assets/LICENSES.md`.
- **Portraits** are the sprite `apps/web/public/site/assets/team-portraits.webp`, rendered from the same Rocketbox bodies by `scripts/assets/render-portraits.cjs` (through the dev-only page `apps/web/tools/portrait/`), facing the camera with the landing page's smile. They replaced the earlier flat, code-drawn portraits, which did not look like the 3D team. The app reads them through `Avatar` in `apps/web/src/xray/brand.tsx`, and the landing page reads them through its `.av` class.
- **Landing page team** is rendered live in the browser by `apps/web/src/landing/studio.ts` (built to `site/studio.js`). It loads the same Rocketbox bodies as the office, through the shared cast table `apps/web/src/office/cast.ts`, plus `site/assets/studio/greet_{f,m}.glb`: five clips (idle, wave, presenting, documents, listening) pruned from the office's animation libraries with gltf-transform. Nothing on the landing is a screenshot of the office. Everyone faces the visitor: bodies turn to the camera, and `apps/web/src/landing/face.ts` turns heads and eyes to it, adds a smile from the mouth-corner, cheek and lid bones, and blinks every few seconds, all on top of the playing clip. A teammate who scrolls into view waves with a fuller smile and makes one gesture (presenting or listening); the page says this is a greeting, not activity. Without WebGL or JavaScript the portraits stand in.

A set of stylised replacement characters was prototyped for the landing page during the redesign. It was removed before release so that one set of characters appears everywhere.
