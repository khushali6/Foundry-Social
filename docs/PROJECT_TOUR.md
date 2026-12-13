# Foundry — full project tour (with screenshots)

All screenshots come from a fresh install opened with the demo brand (**Juniper Coffee**, a made-up shop), taken at 1440 × 900 px. No AI model was connected, so the top bar shows "No model" and the X-Ray used its built-in rules.

---

## 1. What Foundry is

Foundry is a **free, local AI marketing team** that runs on your own computer.

1. You type your website.
2. Seven AI teammates read it, find what your brand is missing and suggest ideas worth posting. Every idea is tied to a real line from your site, or clearly labelled "Suggestion".
3. The team writes and produces the content you choose.
4. Nothing is paid for or published until you approve it, and the backend enforces that.

**Promises the product keeps**
- **Free forever:** no subscription and no mandatory API key.
- **Works with no AI at all:** built-in rules run the X-Ray. If Ollama (free local AI) is installed, Foundry finds it and connects automatically.
- **Paid services are optional:** Claude, OpenAI, Firecrawl, Zernio and media generators. Foundry asks before every paid step, with an optional monthly limit.
- **No invented numbers:** no predicted views, sales or "virality".

### The team

| Teammate | Role | What they do |
|---|---|---|
| Mira | Creative Director | Runs the team and decides what is worth making |
| Noah | Research | Reads your website and the evidence |
| Nia | Strategy | Compares you with competitors and picks the angle |
| Bobo | Ideas | Comes up with ideas and hooks |
| Ava | Critic & QA | Checks every claim and catches mistakes |
| Leo | Production | Turns approved ideas into posts and videos |
| Pip | Intern | Small, read-only jobs; can't publish |

### How it's built

- `apps/runtime`: the Node/Express server and SQLite database. It holds the agents, the job queue, the spend ledger, approvals, the X-Ray and the provider adapters.
- `apps/web`: the React app, with a 3D office built in react-three-fiber.
- `apps/web/public/site`: the public landing page. It is one HTML file using a WebGL shader.
- `packages/shared`: the types shared by the server and the web app.

Everything is stored in one local database file that you can back up with one click.

**Run it:**
```bash
npm install && npm run build && npm start
```
Then open http://127.0.0.1:4777 for the app and http://127.0.0.1:4777/site/ for the landing page.

---

## 2. The app — simple view (the default)

The sidebar has only five items, plus Settings. "Show all tools" opens everything else.

### 2.1 First run
Shown until you have a brand. It has three fields (your website, what you sell and where you post), a "See a demo" button, a "Meet your team" panel and a free local AI panel.

![First run](tour/01-first-run.webp)

### 2.2 Home
The page answers "what do I do now?":
- **Your next step:** a three-step path (Check your brand → Pick an idea → Approve and post) with one button.
- **At a glance:** five cards:
  - what your brand needs;
  - ideas;
  - what the team is working on;
  - what needs your approval;
  - what we learned. This card says "Nothing yet" instead of inventing results.
- The status of free local AI on this computer.

![Home](tour/02-home.webp)

### 2.3 Brand X-Ray
Reads up to a few pages of your site, then shows:
- a positioning summary and key terms;
- **11 basics**, each found or missing, with the sentence it came from;
- what's missing, with fixes;
- 5 ideas, each labelled *From your site*, *Fills a gap* or *Suggestion*;
- 10 hooks and 3 ready-to-make concepts;
- who to talk to and a 7-day plan;
- an optional comparison with up to 3 competitors;
- "How this was made".

You can share the report as a self-contained HTML file or as a 1200×630 PNG card, with an option to hide the brand name and links. Both files are made on your computer and nothing is uploaded.

![Brand X-Ray](tour/03-brand-xray.webp)

### 2.4 Ideas
Lists the X-Ray's ideas and concepts. Each has a **Create this** button that opens Create with the brief already filled in.

![Ideas](tour/04-ideas.webp)

### 2.5 Create (Creative Studio)
A project goes through these steps: brief → evidence → original concepts → timed script → up to 3 critique rounds → **your approval** → production (images, video and voice-over at the platform's exact size) → quality check → report. Nothing paid is generated before you approve.

![Create](tour/05-create.webp)

### 2.6 My AI team
A 3D startup office. Every animation comes from real work, so if nobody is working, they look idle. It has Run/Stop controls, a "focus agent" camera and a live activity feed. This page is optional.

![My AI team](tour/06-my-ai-team.webp)

### 2.7 Settings
Four sections:
- **AI:** free local AI, or paste a key you already pay for. Foundry checks the key and picks a model.
- **Your brand:** edit the details or add another brand.
- **Spending:** an optional monthly limit for paid services.
- **Backup:** one-click backup.

![Settings](tour/07-settings.webp)

---

## 3. The app — "Show all tools"

![All tools sidebar](tour/08-all-tools-sidebar.webp)

| Group | Pages |
|---|---|
| Content | Approvals · Library · Drafts · Calendar · Reports · Campaigns · Growth & Learnings |
| Research | Research · Competitors · Audience · Signals · Video Analysis · Knowledge Graph |
| Brand | Brands · Brand Profile · Brand taste · Social Accounts |
| Setup | Connections & keys · Setup checklist |
| Advanced | Team settings · Skills & Teams · Harness Lab · Evaluations · Prompt lab · Traces · Memory · Activity · AI (advanced) |

**Approvals:** everything waiting for your yes or no.

![Approvals](tour/09-approvals.webp)

**Library:** every asset made, with its metadata.

![Library](tour/10-library.webp)

**Calendar:** scheduled posts.

![Calendar](tour/11-calendar.webp)

**Research:** the research engine, with evidence and sources.

![Research](tour/12-research.webp)

**Competitors:** competitor watch.

![Competitors](tour/13-competitors.webp)

**Brand Profile:** voice, audience and claims.

![Brand Profile](tour/14-brand-profile.webp)

**Connections & keys:** optional services. Keys are stored locally and never shown again.

![Connections](tour/15-connections.webp)

**AI (advanced):** models, routing and the local AI card.

![AI advanced](tour/16-ai-advanced.webp)

**Harness Lab:** how each agent's context and tools are put together.

![Harness Lab](tour/17-harness-lab.webp)

**Traces:** a full record of every AI step.

![Traces](tour/18-traces.webp)

### Safety and reliability
- A spend ledger with caps that pauses and asks before going over.
- Approval gates and duplicate-post protection.
- Prompt-injection screening: instructions found on a web page are treated as data.
- A kill switch.
- A trace of every AI step.

---

## 4. The landing page (`/site/`)

It is one HTML file with vanilla JavaScript and one WebGL shader, and no libraries. It uses your three Gemini videos, re-encoded without audio. Gemini's corner mark is cropped out of every frame.

**Hero:** the shader removes the blue background from the storefront clip, and the cursor drags the scan beam across the shop.

![Landing hero](tour/20-landing-hero.webp)

**Live report panel:** tilts toward the cursor; the idea cards can be dragged; "Create this" runs a demo.

![Landing report](tour/21-landing-report.webp)

**How it works:** spring discs you can fling, idea cards with pulses and a cursor label, and an approval slider.

![How it works](tour/22-landing-how.webp)

![Approve and post](tour/23-landing-approve.webp)

**Meet your team:** the office video and seven teammate chips.

![Team](tour/24-landing-team.webp)

**Free & local and the call-to-action:**

![CTA](tour/25-landing-cta.webp)

**FAQ:**

![FAQ](tour/26-landing-faq.webp)

**On a phone (390 px wide):**

![Phone](tour/27-landing-phone.webp)

The page has no customer logos, testimonials or statistics. Its forms are a demo only and make no network calls.

---

## 5. What's proven and what isn't

**Tested here**
- 266 automated server tests pass.
- The build passes.
- Every page above loads with no browser errors.
- The demo X-Ray, sharing exports, Settings and backup all work.
- The landing page works at desktop, tablet and phone widths.

**Not proven yet**
- A real paid AI key end to end.
- A real Ollama install.
- X-Rays of real websites (the test sandbox can't reach the internet).
- The landing page's frame rate on a real graphics card, and in Safari or Firefox.
