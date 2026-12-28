# Ovelle

Ovelle is a marketing studio that runs on your own computer. You give it your website; four AI teammates read it, suggest what to post, write and compare scripts, and make short videos. Nothing paid or public happens until you approve it.

**Website:** <https://ovelle-procynk78-8959.vercel.app>. The site is only the landing page; the app itself runs locally (see [Quick start](#quick-start)).

![Ovelle landing page](docs/screenshots/01-landing.webp)

## Features

- **Brand X-Ray.** Enter a website. Ovelle reads its public pages (respecting `robots.txt`) and reports what is missing, what is worth posting, hooks, concepts and a seven-day plan. Every point quotes the page it came from or is marked as a suggestion. Export it as an HTML report or a PNG card.
- **Ideas and scripts.** Start from an X-Ray idea or your own brief. The team writes three scripts, compares them and shows you a plan with the estimated cost.
- **Video production.** Images, video and voice-over come from the services you connect (OpenAI, Google Imagen and Veo, ElevenLabs, Higgsfield) and are put together with FFmpeg at each platform's size. Without a video service, Ovelle can make a video from your own product photos.
- **Learning what holds attention.** Import your posts' watch time (average watch time, 2-second hold, completion, a retention curve) or sync it through Zernio. Ovelle shows where viewers left, ties that moment to the script beat on screen, and feeds the lessons into the next ideas.
- **Hook tests.** Re-cut a finished video with 3–5 different opening lines, for free from the same clips. Post them, link each post, and once each has enough views the opening that kept the most viewers becomes the next brief. No winner is named without the data.
- **Live trends, references and your own stories.** Google Trends and RSS feeds are checked every few hours and each trend is tracked as new, rising, peaking or fading; trending sounds from TikTok or Instagram can be pasted in. Reference videos you upload set the editing pace. Your own true stories go into every idea round first.
- **Punchy edits, or film it yourself.** Short videos are cut every 1–2 seconds with punch-ins, cuts on the music's beat and bold captions (or a calm edit if you choose). You can also get a shot list, film each shot on your phone and let Ovelle edit your footage with its own sound.
- **Approvals and spending caps.** Anything that costs money or is posted publicly waits for your approval, and the server enforces it. Monthly and per-project caps stop spending before a limit is crossed.
- **My AI Team.** A 3D office showing the four teammates: Mira (creative lead), Noah (research), Ava (critic) and Leo (production). What they do on screen comes from what the server is actually doing.

## AI: none, local or your own key

Ovelle works at three levels. You can switch at any time in **Settings → AI**.

| Level | What you need | What you get |
|---|---|---|
| Built-in rules | Nothing | X-Ray, ideas and plans from rules applied to your site's text |
| Local AI | [Ollama](https://ollama.com/download) installed | Ideas and scripts written by a model on your computer. Ovelle finds Ollama and suggests a model that fits your memory |
| Your own key | A key for OpenAI, Anthropic, Gemini, Groq, OpenRouter or any OpenAI-compatible service | Ideas and scripts from that service, paid to that service directly |

Keys are stored encrypted (AES-256-GCM) on your computer and are never sent back to the browser.

## Quick start

**Requirements:** [Node.js](https://nodejs.org) 20 or newer and npm. Optional: [FFmpeg](https://ffmpeg.org) on your `PATH` (to assemble videos) and Ollama (for local AI).

```bash
git clone https://github.com/khushali6/Foundry-Social.git ovelle
cd ovelle
npm install
npm run build
npm start
```

Open <http://127.0.0.1:4777>. The first screen asks for your website, what you sell and where you post. No website handy? Press **See a demo** to try it with a made-up coffee shop.

## Screenshots

From a fresh install with the built-in demo brand, no AI connected.

| | |
|---|---|
| ![First run](docs/screenshots/02-first-run.webp) | ![Brand X-Ray](docs/screenshots/03-brand-xray.webp) |
| First run | Brand X-Ray |
| ![Ideas](docs/screenshots/04-ideas.webp) | ![Create](docs/screenshots/05-create.webp) |
| Ideas | Create |
| ![My AI Team](docs/screenshots/06-team.webp) | ![Settings](docs/screenshots/07-settings.webp) |
| My AI Team | Settings |

## Your data

Everything is saved in the `data/` folder next to the code:

| Path | Contents |
|---|---|
| `data/ovelle.db` | SQLite database: brands, X-Rays, ideas, projects, approvals, history |
| `data/master.key` | The key that encrypts your saved API keys |
| `data/workspace/` | Files the team makes: images, videos, voice-overs, exports |

- `data/` is in `.gitignore`, so your work is never committed, and every new clone starts empty.
- Back up with `npm run backup` (safe while Ovelle is running). Keep `data/master.key` too, or you will have to re-enter your keys after a restore.
- Restore with `npm run restore -- data/backups/<file>.db` while Ovelle is stopped.
- To start over, stop Ovelle and move or delete `data/`.
- To keep data elsewhere, set `OVELLE_DATA_DIR`.

## Configuration

Nothing is required: keys can be entered in the app. To set things from the environment instead, copy [`.env.example`](.env.example) to `.env`. The most useful settings:

| Variable | Default | Purpose |
|---|---|---|
| `OVELLE_PORT` | `4777` | Port the app listens on |
| `OVELLE_HOST` | `127.0.0.1` | Address it binds to. Keep it on loopback: there is no login in single-user mode |
| `OVELLE_DATA_DIR` | `./data` | Where the database and files are kept |
| `OVELLE_MASTER_KEY` | random, in `data/master.key` | Passphrase that encrypts saved keys |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY` | unset | AI provider keys |
| `ELEVENLABS_API_KEY` | unset | Voice-over |
| `BRAVE_API_KEY`, `TAVILY_API_KEY` | unset | Web search (DuckDuckGo is used without a key but may rate-limit) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | unset | Sending email. Drafts work without it, and sending always needs approval |

## Development

```bash
npm run dev          # runtime on :4777 and the web app with hot reload on :5173
npm test             # about 490 tests against a scripted model and local fake servers; no API calls
npm run typecheck    # shared types, runtime and web app
```

`npm run test:integration` runs tests against a real AI provider. It is skipped unless you set `OVELLE_IT_PROVIDER`, `OVELLE_IT_MODEL` and `OVELLE_IT_API_KEY`, and it spends your credits.

**Stack:** Node.js, Express and SQLite (`better-sqlite3`) on the server; React 18, Vite and React Three Fiber in the browser; shared types and request schemas with zod.

```
apps/runtime     Server: API and live events, agents, providers, media, database
apps/web         Browser app, plus the landing page in public/site
packages/shared  Types and schemas shared by both
scripts/         Backup, restore and the Vercel build
docs/            Design notes, deployment guides, screenshots
```

## Deployment

- **Landing page on Vercel.** Import the repository and leave `OVELLE_BACKEND_URL` unset. `scripts/vercel-build.mjs` then publishes only the landing page and `/get`, a page with the commands above. Every "Open Ovelle" button becomes "Get Ovelle".
- **The app with Docker.** `docker compose up -d --build` runs it on `127.0.0.1:4777` with data in a Docker volume.
- **A shared server.** Multi-user mode (`OVELLE_MULTI_USER=1`) uses Clerk sign-in and gives each person a separate workspace. It needs HTTPS, a reverse proxy and a persistent disk. Read [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and [docs/MULTI_USER.md](docs/MULTI_USER.md) first; this setup has not been tested against a live host.

## Security

- Binds to `127.0.0.1` and checks the `Host` header and CORS origin on every request.
- Saved keys are encrypted at rest, never returned by the API, and removed from logs and error messages.
- Website fetching blocks private and local network addresses, including after redirects.
- File tools are limited to `data/workspace`. There is no shell command tool.

## Limitations

- Real AI providers, the image, video and voice services, live web search and SMTP were tested against local fake servers that copy their request formats, not against the live services.
- Higgsfield video needs your own Higgsfield subscription and was never tested with a real account.
- Watch-time column names were matched against common export formats; platforms rename them, so an unrecognised column is ignored rather than guessed. Hook tests change the on-screen opening only, not the voice-over.
- Videos longer than one clip are stitched from up to four clips with FFmpeg, tested with local sample media only.

## Troubleshooting

| Problem | Fix |
|---|---|
| `better-sqlite3` fails to install | Use a current Node.js LTS so a prebuilt binary is found, or install a C++ build toolchain |
| Port 4777 is in use | Set `OVELLE_PORT` in `.env` |
| The 3D office is slow or blank | Turn off **Effects** in the office's camera bar and make sure hardware acceleration is on in your browser |
| Videos are not assembled | Install FFmpeg and make sure `ffmpeg -version` works in a terminal |
| Web search is rate-limited | Add a Brave or Tavily key in **Show all tools → Providers** |

## Credits

- People and animations: [Microsoft Rocketbox Avatar Library](https://github.com/microsoft/Microsoft-Rocketbox) (MIT).
- "Glam Velvet Sofa" and "Diffuse Transmission Plant" from the [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets) (CC BY 4.0); "Sheen Chair" and the Kenney City Kit (CC0).
- Full list with file hashes: [apps/web/public/assets/LICENSES.md](apps/web/public/assets/LICENSES.md).

## License

[MIT](LICENSE). The 3D assets listed under Credits keep their own licenses.
