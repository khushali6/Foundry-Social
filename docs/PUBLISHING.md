# Publishing Ovelle: Vercel front end + a server + Clerk sign-in

This is the path for a public, multi-user Ovelle where each person signs in with Google, brings their own model keys and
presses **Connect Higgsfield** to link their own Higgsfield account. Nobody installs anything.

## How the pieces fit

```
Browser ──► Vercel (static web app)  ──/api/*, /auth/*──►  Ovelle server (Docker)  ──► model providers, Higgsfield MCP
               │                                              │  one SQLite file per person, FFmpeg, job queue
               └── sign-in widget loads from Clerk            └── verifies the Clerk session on every request
```

- **Vercel** serves the built web app and passes `/api/*` and `/auth/*` on to the server. The browser only ever sees the Vercel
  address, so sign-in cookies and the server's same-origin check work unchanged.
- **The Ovelle server** is a long-running Node process with SQLite on disk, a job queue and FFmpeg. It cannot run as Vercel
  Functions (no persistent disk, no long jobs), which is why it is a separate service. The repository `Dockerfile` builds it.
- **Clerk** does sign-in. **Google sign-in** is a setting in Clerk, not code.

## 1. Clerk (sign-in with Google)

1. Create a Clerk application. In **User & Authentication → Social connections**, turn on **Google**. (On Clerk's development
   instance Google works with Clerk's shared credentials. For production, Clerk asks you to add your own Google OAuth client:
   follow Clerk's on-screen steps.)
2. Copy the **Publishable key** and **Secret key** from the Clerk dashboard. They go into the server's settings (step 2),
   never into the repository and never into a chat.
3. Add your Vercel address as an allowed origin/domain in Clerk once you have it (step 3).

## 2. The server

The server needs these settings (names only; set the values in your host's dashboard):

| Setting | Value |
|---|---|
| `OVELLE_MULTI_USER` | `1` |
| `OVELLE_PUBLIC_URL` | The address people open, i.e. your **Vercel** address, `https://…` |
| `OVELLE_ALLOWED_HOSTS` | The server's own host name (Vercel passes it as the Host header) |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | From Clerk |
| `OVELLE_MASTER_KEY` | A long random value. It encrypts every saved key. Keep it: losing it makes saved keys unreadable |
| `OVELLE_PORT` | `4777` |

Pick a host by what it keeps:

| Host | Keeps data? | Cost | Notes |
|---|---|---|---|
| **Render, free web service** (`render.yaml`) | **No.** The disk is wiped when the service sleeps (after 15 minutes idle) or redeploys | Free | Good for trying the app. People's brands, projects and saved keys vanish. Render's persistent disks are paid-only |
| **Render, paid + disk** | Yes | Paid | Uncomment the `disk` block in `render.yaml` |
| **A VM with a disk** (`deploy/setup.sh`, `deploy/Caddyfile`) | Yes | Some clouds have an always-free VM tier; check current terms and capacity | Best fit for the SQLite design |

Whatever host you pick, back up the data directory (`scripts/backup-all.mjs`) and keep `OVELLE_MASTER_KEY` somewhere safe.

The host's health check should call `/healthz` (no sign-in, no data).

## 3. Vercel

1. Import the repository as a new project. Framework preset: **Other**. The repository's `vercel.json` sets the install and build
   commands; `scripts/vercel-build.mjs` builds the web app and writes the routing.
2. Add one environment variable in the project settings: `OVELLE_BACKEND_URL` = the server's address, for example
   `https://ovelle-api.onrender.com` (bare address, https, no path). The build stops with a clear message if it is missing or
   not a public https address.
3. Deploy. Then set the server's `OVELLE_PUBLIC_URL` to the Vercel address, and add that address in Clerk.
4. Vercel's Hobby plan is for personal, non-commercial use. A product that other people use belongs on a plan that allows it;
   check Vercel's current terms.

## 4. What each person does

1. Opens your address and signs in with Google.
2. Adds their own model key under **Settings** (stored encrypted, in their own space, never sent to the browser again).
3. Presses **Connect Higgsfield**. They go to Higgsfield, approve, and come back to
   `https://<your address>/api/studio/higgsfield/callback`. The server stores no Higgsfield key; the connection is the person's
   own sign-in. Higgsfield credits are theirs.
4. Pick a video type, write the brief, review the script and the exact plan with its credit cost, and approve.

## Limited access: a waiting list and cohorts of 20

For a small budget you can let only a few people in at a time. Turn it on with `OVELLE_ACCESS_CONTROL=1` (plus
`OVELLE_ACCESS_SLOTS`, `OVELLE_ACCESS_DAYS`, and `OVELLE_ADMIN_USERS` = your own Clerk user id).

How it works:
- Anyone can sign in with Google, but until admitted they see a waiting-list page with their place in line. **No workspace is
  opened for them**, so they use no storage or compute. Their API calls get `403 access` and are rate limited.
- You admit the next batch: `docker exec <container> node apps/runtime/dist/auth/accessCli.js admit-next` (oldest first, never more
  than the free places). Also `list`, `admit <id>`, `revoke <id>`, `extend <id> <days>`. The same actions exist as admin API
  calls under `/admin/api/access/*` for the ids in `OVELLE_ADMIN_USERS`.
- Each person gets `OVELLE_ACCESS_DAYS` days. When the window ends the person is blocked, the place frees up, and the next batch
  can be admitted. An expired person can still export or delete their own data, nothing else. Their data stays on disk until
  you or they delete it; Ovelle never deletes it on its own.
- The list lives in its own small file, `access.db`, next to the per-user workspaces. It holds only the sign-in id, the status and
  dates (and an email only if the sign-in token carries one). Nothing a person made is in it.
- Admitting is manual on purpose, so you decide when a batch starts. Back up `access.db` with the rest of the data directory.

### How the system keeps people apart
- **Per-person workspace.** Each person has their own folder with their own database, files, saved keys (encrypted), budgets and
  AI team. Brand memory, what the studio has learned from past videos, the knowledge graph, research and media all live in that
  person's database and are scoped to the brand inside it. No query crosses people, and a person only ever reaches their own
  workspace (tested with two users in `multiUser.test.ts`).
- **Per-person limits.** Request rate, write rate, storage and spend caps are per person; the whole server queues heavy video
  rendering through one shared gate so a few people cannot starve the machine.
- **Export and delete.** Each person can export or delete everything from Settings, or via `DELETE /api/account`.

## Honest limits

- **Not yet run end to end.** The pieces are tested separately (sign-in, routing config, hosted Higgsfield connect with a
  stand-in server, the studio pipeline). A full live pass (Vercel → server → Clerk → Higgsfield → a real clip) needs your
  accounts and has not been done.
- **Streaming through Vercel.** The app updates live over a long-lived event stream. Vercel passing it on from an external server
  has not been tested here; the app reconnects on its own, but check it on your deployment.
- **Higgsfield's terms** for apps that act on a user's account through MCP have not been read here. Email
  support@higgsfield.ai before opening this to the public.
- **Reference photos.** Hosted Higgsfield clips are made from text only. Product photos are not yet sent to Higgsfield as
  references, so a product can look different from clip to clip.
- **Free tiers change.** Check each provider's current limits and terms before relying on them.
