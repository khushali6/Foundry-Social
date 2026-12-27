# Changelog

## Unreleased

- Polish pass with the unslop checklist: text sizes on one scale (nothing under 12px, no half sizes), no negative letter spacing on small text, weight 500 for small headings and bold text, spacing on a 4px grid, buttons share the input corner radius, primary buttons change colour on hover instead of lifting with a shine sweep, section labels on the landing are plain text, no floating chip or drifting background image, a calmer gap above the closing section, and the search box reads "Search".
- New logo: three paper ribbons swirling around a play-shaped opening, one lit apricot, on a navy tile (the owner's artwork). It is the favicon, the app icons, and the logo in the app sidebar, the landing nav, sign-in, the waiting list and on the office wall.
- The landing page opens with a live 3D version of the logo (`/site/assets/logo3d.js`, plain WebGL, no library): the ribbons fly in and lock together, the mark tilts toward the pointer, opens slightly on hover, spins on click, turns a third every few seconds and with scrolling, and pauses off screen. With reduced motion it is still; without WebGL it shows the artwork.
- Operator screen at `/admin` for the waiting list (places in use, who is waiting, admit the next group, admit one, +3 days, turn off). Emails are shown as plain text.
- Live updates catch up by polling if the event stream is cut or held back by a proxy, and never show an event twice.
- A proxy's own error page (too large, server down) now shows a plain message instead of a parse error.
- Replies from the API and auth are `no-store`, so a shared cache in front never keeps one person's data for another.

### Limited access: waiting list and cohorts
- `OVELLE_ACCESS_CONTROL=1` on a shared server: only `OVELLE_ACCESS_SLOTS` people (default 20) at a time, each for `OVELLE_ACCESS_DAYS` days (default 7). Everyone else who signs in sees a waiting-list page with their place; no workspace is opened for them. You admit the next batch with `node apps/runtime/dist/auth/accessCli.js admit-next` (or the `/admin/api/access/*` calls for the ids in `OVELLE_ADMIN_USERS`). When a window ends, the person is blocked, the place frees up, and they can still export or delete their own data. Off by default. See `docs/PUBLISHING.md`.

### Video types, shot-first prompts, Vercel publishing
- **Choose the kind of video** on New video: What's the difference?, Explainer, Candlestick charts (chart-reading education), Read-along story (silent), Promo / launch, Myth vs truth, Quick tips, or Any style. A product video in a UGC style keeps its own mode. Each type fixes the beat structure and the rules Mira writes to, and Ovelle writes every spoken line, on-screen line and the closing punchline in full. Checks flag placeholders, a missing punchline, read-along lines that can't be read in time, and (for candlestick) any buy/sell call, prediction or income claim, plus a missing "educational, not financial advice" line. See `packages/shared/src/themes.ts`, `apps/runtime/src/intel/themes.ts`.
- **Prompts for the video model now lead with the shot**: subject and one action first, then style, a compact look block (about 600 characters instead of 1,400), then negatives (watermark, extra fingers, warped faces, floating objects). Fixed the contradiction where a branded product was asked for together with "no logos". Script rules now steer away from shots video models draw badly (reflections, droplets on skin, readable text).
- The approval card says plainly when the critic still recommends changes after the last round.
- **Publishing**: `vercel.json` + `scripts/vercel-build.mjs` build the web app for Vercel and pass `/api` and `/auth` to the server; `render.yaml` for the server; a public `/healthz` for host health checks. See `docs/PUBLISHING.md`. Not yet deployed or run end to end; free server tiers that wipe their disk are called out there.

### Script check and look fix
- New `scripts/scriptQuality.ts` shows how a script becomes shot requests for Higgsfield, with no video and no credits.
- Fixed: the look block of every shot prompt could say "evening lamps" while the script said "morning light". It now follows a light named in the script.

### Hosted Connect Higgsfield (sign in once)
- On a hosted Ovelle, **Connect Higgsfield** redirects to Higgsfield's sign-in (OAuth 2.1 + PKCE via its MCP server), returns to `/api/studio/higgsfield/callback`, and keeps the connection with an encrypted refresh token, so users do not sign in again and again. Requires `OVELLE_PUBLIC_URL`.
- Ovelle allows only nine Higgsfield tools and never sends billing switches, because Higgsfield's token scope cannot be narrowed.
- Video on the hosted app: quote → exact-quote generate → saved job id → wait → safe download. Refuses when the quote exceeds the approved credits or the balance. Text-to-video only; reference photos are not sent.
- Tested against a stand-in Higgsfield only; not yet against the live service. The generate and job-status reply shapes are unverified.

### Connect Higgsfield with one click (no terminal)
- **Connect Higgsfield** under Settings → Providers → Media, and in the New video panel: it opens Higgsfield's own sign-in page in your browser. You approve there, then pick a workspace if your account has more than one. The card then shows *Connected · plan · credits left*, with **Disconnect**. The terminal steps are gone from the app.
- Higgsfield's official connector (`@higgsfield/cli`, MIT) is now installed with Ovelle as a pinned optional dependency. Its installer checks the download against the checksums it ships. A copy you installed yourself still works.
- Fixed: the CLI says "No workspace selected" even when you aren't signed in, which used to look like a half-finished setup. Connect now checks and starts the sign-in when it's needed.
- Safety: the sign-in link shown is only ever a `*.higgsfield.ai` page. Ovelle never asks the connector for its token. The workspace must be one Higgsfield listed. The connect, workspace, cancel and disconnect endpoints need a JSON body and Ovelle's own origin, so another website can't start a sign-in or sign-out. They are refused on hosted (multi-user) servers, where the subscription connect isn't available. Connects and disconnects are audit-logged.
- Checked with Higgsfield's real program up to the sign-in page (link found, cancel works) and with a stand-in for the rest of the flow in the browser. **Not yet tried with a real Higgsfield account.**

### Higgsfield through your subscription (CLI), API integration removed
- **Higgsfield video now runs through Higgsfield's official CLI** on your computer, signed in with your own account, and uses your **subscription credits** instead of API billing. Set up with `npm install -g @higgsfield/cli` and `higgsfield auth login`, then **Check again** under Providers → Media. Details: [docs/STUDIO_FLOW.md](docs/STUDIO_FLOW.md#higgsfield-through-your-subscription-one-click-connect).
- **Removed:** the Higgsfield API key setting, the Higgsfield API image and video adapters and the key check. A saved `HIGGSFIELD_API_KEY` is deleted on start (audit-logged). Images now prefer OpenAI, then Imagen; video falls back to Veo.
- **Credits are protected like dollars:** the approval card shows *≈ N credits (you have M)*, Start is blocked when the balance is too low, and a new optional **Higgsfield credit cap** per video pauses and asks before going over. Credits are held in the spend ledger in the same atomic step as the dollar caps, and a crashed clip resumes its Higgsfield job instead of paying again.
- The CLI is run without a shell, with an allowlisted environment (no other API keys or Ovelle secrets), never as `hf`, and Ovelle never reads its sign-in token. Hosted (multi-user) servers show it as local-app only.
- Tests no longer load the developer's `.env` file.
- Database: migration 16 adds one column (`spend_ledger.credits`). Existing migrations are unchanged.
- **Not verified against a real Higgsfield account:** tested with a fake CLI only (Higgsfield's servers aren't reachable from the build environment). The CLI's JSON is read defensively because its format isn't a published contract.

### New video: research or your own idea, three scripts compared
- **New video screen.** Pick how to start: **Research it for me**, **I have an idea**, or **Product video**. Then pick TikTok, Instagram Reels or YouTube Shorts, a length (15, 30, 45 or 60 s), the voice, and optional product photos. Budget, music, your own clips and shot count sit under Advanced. The estimated media cost is shown next to **Start video**. Images, carousels and LinkedIn are no longer offered on this screen; the API still accepts them.
- **Research it for me.** Noah runs fresh research on the brief, with a source for every fact. Recent research (last 14 days, at least 6 facts on the brief) is reused instead. If the search finds nothing, the project says so; nothing is made up.
- **I have an idea.** Mira keeps the idea's core and the parts that must stay, and writes 5 sharper versions, each saying what changed and why. Your idea as written is judged alongside them. Versions that drift from your idea are dropped.
- **Three scripts compared.** The top 3 ideas each get a full script, checked and fixed once. Ava ranks them in two opposite orders and a win counts only if it holds both times. Runner-ups can be swapped in for free while the project waits for approval. Labelled *best by our checks, not a prediction of views*.
- **Better video.** One shot per beat (up to 8 clips), a frame from the first clip carried into the later ones for continuity, captions and cuts timed to the real words of the ElevenLabs voice-over, a voice choice, and loudness normalised to −14 LUFS. **Fewer, longer shots** stays available as a cheaper option.
- Database: migration 15 adds one column (`creative_projects.craft`). Existing migrations are unchanged.
- Not verified yet: none of this has been run against the live Higgsfield, ElevenLabs or Groq APIs. Seedance 2.5 is not offered because its request format isn't documented.

### Video craft skills
- Added three fixed craft skills, built from vargHQ's MIT-licensed video skills and the TikTok, Google and Instagram guidance they cite. Details and sources are in [docs/SKILLS.md](docs/SKILLS.md).
- **Script craft.** Mira's hooks and scripts follow written rules: the topic in the first line, a hook that works muted, one structure, a re-hook in longer videos, lines written for the ear, visuals as real filmable footage, and an ending on the payoff.
  - A new automatic checker runs in every critique round. It looks at words per beat, hook timing, warm-up openers, on-screen read time, beats longer than one clip, missing visuals, machine phrasing, long sentences, "and then" chains, a clear action for product videos, and outros.
  - Ava now quotes the beat behind each problem: inventions, hook misses, beats that could be cut, unsayable lines, unproducible shots.
- **Attention checklist.** Every script shows a yes / not yet checklist with a source for each check, under the script, on the approval card and in the report. It is labelled as a checklist, not a prediction of views.
- **Look bible.** Each project gets one light, palette, camera character and person (or pair of hands), plus realism notes. These are added to every image and video prompt, so all shots share one theme and look filmed rather than generated.
  - The vision check also looks for signs a shot was generated, and compares each new shot with the first accepted shot of the post.
- Nothing about approvals, budgets, claim blocking, policy or the UGC honesty rules changed.

### Name and logo
- Renamed the product from Foundry to Ovelle everywhere people see it: the app, sign-in page, landing page, share image, 3D office wall sign, exported reports, error messages and docs.
- New logo: an O made of four arcs, one for each teammate, with the gold one stepping forward. Files are in `apps/web/public/brand/` (SVG icon, SVG mark, 180 and 512 px PNGs). It replaces the asterisk and sparkle marks and is now the favicon.
- Internal names are renamed too: `@ovelle/*` packages, `OVELLE_*` environment variables, the `ovelle.db` database file, `ovelle-*` backups and exports, the `ovelle` service, user and `/srv/ovelle` folder in the server deploy files, and the code's class names (`Ovelle`, `OvelleError`, `OvelleEvent`).
- Existing installs keep working with no manual steps. Old `FOUNDRY_*` variables are still read when the `OVELLE_*` name is not set. A `foundry.db` (with its WAL file) is renamed to `ovelle.db` before it is first opened, in every hosted user space too. Old `foundry-*` backups are still listed, pruned and restorable, `deploy/update.sh` updates a server installed under `/srv/foundry`, and saved browser layout choices carry over.
- Kept on purpose, because changing them would break existing data or safety: the key-encryption salt, idempotency keys already sent to Zernio and media providers (duplicate-post protection), the `foundry://` evidence-source ids and the stored `content_items.source` value in existing databases, and the Docker volume name `foundry-data`.

### Backend security and robustness
- Fixed: route guards could be bypassed by spelling an API path differently (`/API/agents`, `/api/agents/`, `//api/agents`). Express matched those paths but the guards compared exact strings, so the fixed team could be changed and, in hosted mode, the private-address check on provider URLs, the rate limiter, the storage cap and the local-AI lock could be skipped. Routing is now case-sensitive and strict, and every guard checks a normalised path.
- Hosted mode: model-provider calls and media downloads now check the resolved address when the connection opens (as web reads already did). A hostname that resolves to a private or metadata address is refused, even after the URL passed validation.
- Invalid JSON now returns 400 and oversized bodies return 413, instead of a 500 server error.
- `limit`, `after`, `months`, `days` and `k` query values are clamped to a safe range. Non-numbers no longer cause a database error, and negative values no longer mean "unlimited".
- Responses now carry `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Content-Security-Policy: frame-ancestors 'self'` and `Referrer-Policy: same-origin`.

### Landing page
- New homepage demo, "One brand. One brief. An entire AI marketing team.": a labelled, simulated run for the fictional brand Lumen & Leaf. It covers research, ideas (with rejections and scores), a script that goes back twice, production, Ava's review (which sends back a take that never shows the can) and an Instagram Reel publish (with a caption sent back for a health claim). The final Reel is the owner's supplied 10-second clip, playable with sound. You can play, pause, restart, change speed and jump between steps. Nothing on the page calls a model, Higgsfield, ElevenLabs or Instagram.
- Fixed: the 3D teammates' heads could grow spikes. Face offsets were added every frame to bones the current clip does not animate, so they built up over time; each offset is now taken back off before the next one goes on.
- Removed the Brand X-Ray evidence section (the Juniper Coffee page and the Hairline figure) and its navigation. The Brand X-Ray feature in the app is unchanged.
- The 3D teammates now turn to face the camera, make eye contact, smile and blink.
- Avatars across the app, sign-in page and landing now use portraits rendered from the same 3D models.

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
