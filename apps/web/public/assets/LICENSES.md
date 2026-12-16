# Third-party 3D assets and licences

Every shipped model is listed with its SHA-256 in `manifest.json`; the licence texts are in `licenses/`. All are cleared for commercial use. No paid assets, subscriptions or non-commercial licences are used.

| Folder | Source | Licence | Used for | Attribution |
|---|---|---|---|---|
| `models/people` | [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox) — avatars Female_Adult_01/03/05, Male_Adult_02/05/08/11 (casual clothes) and 19 animation clips per body type | MIT (© 2020 Microsoft) | the seven team members and their animations | Keep `licenses/rocketbox-LICENSE.md` with the files |
| `models/khronos/SheenChair.glb` | [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SheenChair) | CC0 1.0 | lounge armchairs | not required |
| `models/khronos/GlamVelvetSofa.glb` | [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/GlamVelvetSofa) (modelled after a Wayfair product) | **CC-BY 4.0** | lounge sofa | **Required**: "Glam Velvet Sofa — Khronos glTF Sample Assets, CC BY 4.0" |
| `models/khronos/DiffuseTransmissionPlant.glb` | [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/DiffuseTransmissionPlant) by Eric Chadwick | **CC-BY 4.0** (with CC0 parts) | potted plants | **Required**: "Diffuse Transmission Plant by Eric Chadwick — Khronos glTF Sample Assets, CC BY 4.0" |
| `models/city` | Kenney — [City Kit (Commercial)](https://kenney.nl/assets/city-kit-commercial) | CC0 1.0 | distant skyline | not required |

The CC-BY credits above are also shown in the app (Settings → Data → Credits) and in the README.

Desks, chairs, monitors, keyboards, shelving, meeting/coffee tables, planters, rugs, floor and wall materials are modelled and textured procedurally in `apps/web/src/office/furniture.tsx` and `materials.ts` (original work, MIT).

## Rebuilding the characters
`scripts/assets/rocketbox-convert.cjs` downloads the pinned Rocketbox commit from GitHub, converts FBX + TGA to meshopt GLB (1024 px textures, metres), and builds the shared animation libraries (`anims_f.glb`, `anims_m.glb`, in-place walk cycles). It is a dev-only tool; the app never downloads assets at runtime.

Landing page clips: `site/assets/studio/greet_f.glb` and `greet_m.glb` are subsets (five clips each) of `models/people/anims_f.glb` and `anims_m.glb` above, re-saved with gltf-transform. Same source, same licence.
