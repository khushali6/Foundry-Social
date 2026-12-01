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

## Brand-intelligence platform (400–420)

Captured from the UI harness with `INTEL_DEMO=1` (`apps/runtime/tests/intelDemo.ts`): a **fictional** brand (“Slowbar Chocolate Co.”), its fictional website, a market page, a trend page and a competitor site are served by a local fixture server, and a local fake of the Zernio API returns fictional posts and comments. Everything on these pages was produced by the real services (research engine, ingestion, FFmpeg analysis, scoring, QA, approval-gated publishing request) running in “no model configured” mode — which is why concepts and drafts are labelled *template (no model configured)*.

| File | Page |
|---|---|
| `400-office-during-research-1920` | Home while a research run executes: agents walk to each other with the real stage hand-off messages; the mission card shows the run's current stage |
| `401/418-intel-research` | Research Center — 15 stages with per-stage outcome and detail |
| `402-intel-research-coverage` | Coverage report: what was not analysed and why, limitations |
| `403-intel-intel` | Brand Intelligence — synthesis and the fact browser (claim types, evidence quotes) |
| `404/405/420-intel-graph*` | Knowledge Graph — edge evidence/correction panel, node panel, full graph |
| `406/419-intel-studio` | Campaign Studio — explainable 100-point score breakdown |
| `407-intel-production` | Drafts with Ava's QA checklist |
| `408-intel-calendar` | Calendar & Publishing (post awaiting approval) |
| `409-intel-performance` | Normalised performance and learnings |
| `410-intel-audience` | Audience insights, languages, questions, objections |
| `411-intel-library` | Content Library |
| `412-intel-analysis` | Content Analysis — FFmpeg metadata, keyframes, observations, transcription status |
| `413-intel-social` | Social Accounts — linked, connected in Zernio, discovered-not-analysed |
| `414–417` | Competitors, Reports, Get started, Usage & Jobs |
