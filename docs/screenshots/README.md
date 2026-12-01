# Office verification screenshots

Captured from the running app (headless Chromium, software WebGL) with `?debug` fixtures only where noted.

| File | What it shows | Source of state |
|---|---|---|
| `*-1-overview` | Full office, default camera, all six employees | debug fixture: each agent pinned to its desk with a distinct status |
| `*-2-closeup-<agent>` | Close-up of each employee seated at their workstation (Focus agent) | same fixture |
| `*-3-seated-at-workstations` | All six seated, labels hidden | same fixture |
| `*-4-collaborating` | A real hand-off: one agent has walked to a colleague's desk during a mission | **real backend run** (mock model in the UI harness) |
| `*-5-all-labels` | Every name card + live caption visible, none overlapping or under the HUD | debug fixture |

Resolutions: 1920×1080 and 1440×900. Software rendering runs at ~1–2 fps, so the harness lengthens visit dwell time to let walks finish; on a GPU this is not needed.
