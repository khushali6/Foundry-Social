# Changelog

## 1.1.0 — 2026-12-17

Covers everything on `studio-transformation` since `main` (17fcd2a).

### Product
- Creative studio workflow with four fixed agents: Mira (Creative Director), Noah (Researcher), Ava (Critic and QA) and Leo (Production). Owners choose models, keys and content type. They cannot add, remove or customise agents.
- Brand X-Ray: reads a site's pages and records quotes as evidence. Local AI through Ollama is optional, and the first run is free.
- Ideas, Create, Campaigns and Approvals reorganised around a single next step. The exact plan must be approved before anything is spent.
- The team workspace (3D office) now sits beside a panel showing the current work, each agent's real status and live activity. Characters only move in response to real agent events.
- Media production: image, video and voice adapters (Gemini, Veo, Higgsfield, ElevenLabs, when their keys are set), plus UGC-style product videos.
- One Settings page covering AI, brand, spending and backup.

### Hosted multi-user mode
- Clerk sign-in (Google, GitHub or email), with each tenant's data kept separate.
- Account deletion, data export, verified backups, a storage cap and checks on uploads.

### Safety and reliability
- Spending reservations and budget caps. Outages are not counted as charges.
- Protection against duplicate publishing, and reconciliation of publishes whose outcome is unknown.
- Prompt-injection screening and checks on claims and originality. Similarity checks do not guarantee copyright compliance.
- Gateway: abort-aware limiter, circuit breakers, a retry budget and request IDs.
- Studio projects survive imperfect model output and can be retried after a failure.

### Design and accessibility
- A new design system, landing page and sign-in page.
- All 36 screens redesigned and their copy rewritten, with page titles matching menu labels.
- A mobile tab bar and phone layouts with no horizontal overflow.
- axe reports 0 violations across 28 pages.

### Not verified in this release
- Hosted multi-user sign-in against a live Clerk instance.
- Paid media production.
- The full Create brief flow with real media keys.
