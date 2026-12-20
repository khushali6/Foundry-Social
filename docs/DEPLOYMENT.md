# Deploying Ovelle

Ovelle is a **local-first, single-owner** application. It has no login screen: whoever can reach its port can use it, spend your API credits and approve posts. Every deployment option below keeps that in mind.

## 1. Local (recommended)

```bash
npm install
npm run build
npm start            # http://127.0.0.1:4777
```

Data lives in `./data` (SQLite database, AES-256-GCM-encrypted credentials with `data/master.key`, workspace files, uploaded media, backups). Back it up with `npm run backup`.

Optional local tools that unlock more of the platform — none are required:

| Tool | What it enables | Without it |
|---|---|---|
| `ffmpeg` / `ffprobe` | Video metadata, scene changes, keyframes, loudness (Content Analysis) | Uploads are stored; analysis is reported as unavailable |
| whisper.cpp (`whisper-cli` + `WHISPER_MODEL=/path/model.bin`) or the `whisper` CLI | Local transcription of uploaded media | Transcript marked “skipped” with the reason |
| Ollama (`http://127.0.0.1:11434/v1`) | A free local model for extraction, concepts and drafts | Deterministic extraction and template concepts, clearly labelled |

## 2. Docker Compose (local machine)

```bash
docker compose up -d --build        # http://127.0.0.1:4777
docker compose logs -f ovelle
```

- The port is published on **127.0.0.1 only**. The container listens on `0.0.0.0` internally, and the Host-header guard (`OVELLE_ALLOWED_HOSTS=localhost,127.0.0.1`) rejects requests addressed to any other name (DNS-rebinding defence).
- Data is stored in the named volume `foundry-data` (`/data` in the container). The container runs as an unprivileged user (uid 10001).
- The image includes `ffmpeg`. Transcription engines are not bundled (large models); mount one in and set `WHISPER_MODEL` if you want transcripts.
- Keys can go in `.env` (see `.env.example`, which contains no real keys) or, preferably, be entered in the app under **Env & Keys** (stored encrypted, never shown again).
- Ollama on the host: set the provider base URL to `http://host.docker.internal:11434/v1` and uncomment `OVELLE_ALLOW_PRIVATE_NETWORKS: "1"` in `docker-compose.yml`. That flag also lets research fetch private-network URLs, so leave it off unless you need it.

Behind a TLS-inspecting corporate proxy, pass the proxy and its CA as a **build secret** (it is not stored in the image):

```bash
docker build --secret id=extra_ca,src=/path/to/proxy-ca.crt \
  --build-arg HTTPS_PROXY=http://proxy:3128 --build-arg HTTP_PROXY=http://proxy:3128 -t ovelle:local .
```

`--build-arg SYSTEM_PACKAGES=0` skips apt entirely (for networks where Debian mirrors are blocked); the image then has no ffmpeg and media analysis reports itself as unavailable.

Backups with Docker:

```bash
docker compose exec ovelle node -e "fetch('http://127.0.0.1:4777/api/data/backup',{method:'POST',headers:{host:'localhost'}}).then(r=>r.text()).then(console.log)"
docker run --rm -v foundry_foundry-data:/data -v "$PWD":/out busybox tar czf /out/foundry-data.tgz /data
```

## 3. Hosted / remote access (advanced)

Only do this if you need to reach Ovelle from another device. **Never expose port 4777 directly to the internet.**

Required:

1. **Authentication in front of Ovelle.** Use a reverse proxy that enforces login before any request reaches Ovelle — e.g. an identity-aware proxy (Cloudflare Access, Tailscale Serve/Funnel with ACLs, oauth2-proxy, Authelia) or at minimum HTTP basic auth over TLS. A private VPN (Tailscale/WireGuard) with no public exposure is the simplest safe option.
2. **TLS** terminated at the proxy.
3. **Allowed hosts.** Set `OVELLE_ALLOWED_HOSTS` to the exact public hostname(s), e.g. `ovelle.example.com`. Requests for any other Host are refused.
4. **Keep Ovelle on a private interface.** Publish the container only to the proxy (same Docker network or `127.0.0.1`), not to `0.0.0.0` on the host.
5. **Persistent, backed-up volume** for `/data`, and a strong `OVELLE_MASTER_KEY` (or keep the generated `master.key` backed up separately — without it stored credentials cannot be decrypted).
6. **Budgets.** Set the monthly limits under **Usage & Jobs** and per-provider budgets before connecting paid APIs.

Example Caddy front-end with basic auth (generate the hash with `caddy hash-password`):

```caddyfile
ovelle.example.com {
  basicauth {
    owner $2a$14$REPLACE_WITH_BCRYPT_HASH
  }
  reverse_proxy ovelle:4777 {
    header_up Host ovelle.example.com
  }
}
```

and in `docker-compose.yml`: remove the `ports:` mapping, put Caddy and Ovelle on the same network, and set `OVELLE_ALLOWED_HOSTS: ovelle.example.com`.

What is still single-user when hosted: there are no per-user accounts or roles; every authenticated person acts as the owner (including approving publishing). Treat access to the proxy login as owner access.

## What runs where

| Component | Location |
|---|---|
| Runtime + REST API + SSE events + static web app | one Node 22 process (`apps/runtime/dist/index.js`) |
| Database | SQLite (WAL) file in the data directory |
| Background work (research runs, social sync, media analysis, publishing) | durable job queue inside the same process — leases, heartbeats, retries with backoff, dead-letter, resume after restart |
| External calls | only from the runtime, through backend connectors: model providers, Firecrawl, Zernio, web search, the brand's websites. API keys are never sent to the browser and never placed in model prompts. |

## Higgsfield connect (hosted)
Set `OVELLE_PUBLIC_URL` to the https address users open. Higgsfield returns users to `${OVELLE_PUBLIC_URL}/api/studio/higgsfield/callback`; the host must reach `mcp.higgsfield.ai`, `higgsfield.ai` and `clerk.higgsfield.ai`. No Higgsfield key is stored on the server.

## Where a published Ovelle can run
For the full recipe (Vercel front end, server, Clerk with Google sign-in), see [PUBLISHING.md](PUBLISHING.md).

Ovelle is a long-running Node server with a per-user SQLite database on disk, background jobs and FFmpeg. It needs **a container or VM with a persistent volume** (for example Fly.io, Railway, Render with a disk, or your own VPS using the provided Dockerfile). **Serverless hosting such as Vercel Functions is not a fit** (no persistent disk, no long-running jobs). The static web app may be served by the same container. Required for a public, multi-user deployment: `OVELLE_MULTI_USER=1`, `OVELLE_PUBLIC_URL` (https), Clerk keys, a strong `OVELLE_MASTER_KEY`, the `/data` volume backed up, and the reverse proxy forwarding `X-Forwarded-*` (the server trusts one proxy hop). Not yet verified against a live host, live Clerk, or live Higgsfield.
