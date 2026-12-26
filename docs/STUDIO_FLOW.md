# What happens when you create a project (end to end)

This walks through every step from pressing **Start video** in Studio to a post going out and its results coming back. It follows the code as it is now: `apps/runtime/src/intel/studio.ts`, `studio-craft.ts`, `media/generation.ts`, `media/assembly.ts`, `media/vision.ts`, `intel/publishing.ts` and `intel/performance.ts`.

Throughout, a **Lumen & Leaf 20-second Instagram Reel** (video and voice-over) is used as the example.

---

## The flow at a glance

```
 You fill the brief
        │
        ▼
 0. Pre-start check ── missing key/tool? ──► form shows what's missing + a box to paste each key (nothing starts, nothing spent)
        │ ok
        ▼
 1. Project created (status: queued) ──► background job "studio.plan"
        │
        ▼
 1b. Research for the brief  Noah           search + reading  only in "Research it for me"
        ▼
 2. Evidence pack            Noah           no AI call       status: gathering
        ▼
 3. Wide ideas (≈20)         Mira           1 AI call        status: ideating
    ("I have an idea": 5 sharper versions of your idea instead, plus your idea as written)
        ▼
 4. Rule scoring + filters   (code)         no AI call
        ▼
 5. Rubric judge             Ava            1 AI call
        ▼
 6. Top 3 → 10 hooks each    Mira           1 AI call
        ▼
 7. Pick the concept         Mira           no AI call
        ▼
 7b. Script comparison       Mira, Ava      3 scripts written, checked, fixed once, compared in two orders
        ▼
 8. Script ⇄ critique        Mira ⇄ Ava     2 AI calls per round, max 3 rounds     status: scripting / critiquing
        ▼
 9. YOUR APPROVAL  ◄── nothing paid has been generated yet                         status: awaiting_approval
        │  approve / request changes / reject / switch concept
        ▼
10. Production               Leo            paid media calls  status: producing
      your own assets first → generate images / clips / voice → vision check (Ava) → re-make only failed parts
        ▼
11. Assembly (FFmpeg)        clips + voice + music + captions → one video at the exact size
        ▼
12. Resizes + QA             exact size, duration, file present, vision result      status: qa
        ▼
13. Report                   status: completed
        ▼
14. (optional) Edit in plain words  → only changed parts re-made, after a new approval
        ▼
15. Draft → Calendar → PUBLISH APPROVAL → Zernio schedules/posts
        ▼
16. Metrics come back → normalised → learnings → feed future ideas
```

There are **two human gates where money or publishing is involved**: the production approval (step 9) and the publish approval (step 15). A third gate appears only if a budget cap is hit.

---

## Two ways to start, and three scripts compared

The **New video** screen is for short vertical videos only (TikTok, Instagram Reels, YouTube Shorts). Images, carousels and LinkedIn still work through the API; the screen just doesn't offer them. You pick one of three starts:

| Start | What you give | What the team does first |
|---|---|---|
| **Research it for me** | A product or topic and who it is for | Noah runs fresh research on that brief (what people say, competitors, current trends), with a source for every fact. If research for this brand finished in the last 14 days and already has at least 6 facts on the brief, that research is reused and the project says so. If the search finds nothing, the project says so and carries on with the brand profile: nothing is made up to fill the gap. |
| **I have an idea** | Your rough idea | Mira pulls out its core and the parts that must stay, then writes 5 sharper versions. Each says what changed and why. Your idea, as written, is judged alongside them. Ava judges all of them, including how faithful each is to your idea; a version that drops the core is dropped. The best 3 go on. |
| **Product video** | Product photos, a style and who is on screen | The UGC flow in [UGC.md](UGC.md). |

**Script comparison (both modes).** Instead of writing one script and polishing it, Mira writes full scripts for the top 3 ideas. Each runs through the automatic checks and the attention checklist, gets one fix round if a major issue remains (the fix is kept only if it is not worse), and scripts with a hard failure are taken out. Ava then ranks the rest twice, in one order and then reversed. A win counts only if she picks the same script both times; if the two orders disagree, the checks decide (fewest issues, then most checklist items passed). The winner goes into the normal critique loop (step 8).

On the project page you see all three scripts, why the winner won, and a **Use this script instead** button on each runner-up while the project waits for your approval. Switching is free: no new writing, the checks run again, and you get a fresh approval card. The comparison is labelled *best by our checks, not a prediction of views*.

**Video choices on the screen:** length (15, 30, 45 or 60 s), voice (ElevenLabs or OpenAI voices, whichever voice provider is set up), optional product photos (sent to the video provider as references, after you confirm they are yours), and under Advanced: goal, audience, budget cap, music, your own clips, extra 9:16 sizes, and **Fewer, longer shots** (cheaper, less variety).

---

## Who does what (the team in the office)

| Agent | Job in a project |
|---|---|
| **Noah** | Collects references for the brief, checks what is actually known, lists gaps, and withholds suspicious source text |
| **Ava** | Critic. Judges ideas against a rubric, critiques each script, and runs the vision check on generated media |
| **Mira** | Creative lead. Brainstorms the wide ideas, writes 10 hooks per shortlisted idea, picks the final concept, writes and revises the script, and asks you for approval |
| **Leo** | Producer. Generates media, assembles the video, handles budget pauses and publishing |

What you see in the 3D office follows the real job. An agent walks to their desk when they start a step ("Writing the script · …") and goes idle when it ends. The chat lines in the activity feed are written by the code at each step, so they describe what really happened (counts, titles, issues). They aren't made up.

---

## Step 0 — The brief form and the pre-start check

**What you enter** (New video screen):
- **How to start:** Research it for me, I have an idea, or Product video (see above).
- **What the video is about**, or **your idea**: at least 10 characters.
- **Where it goes:** TikTok, Instagram Reels or YouTube Shorts. Each fixes the exact size, 1080×1920.
- **Length:** 15, 30, 45 or 60 s.
- **Voice:** voice-over on or off, and which voice.
- **Product photos** (optional).
- **Advanced**, all optional:
  - goal and audience;
  - how many rough ideas to brainstorm in research mode (3–24, default 20);
  - a budget cap for this project;
  - fewer, longer shots instead of one shot per beat;
  - whether to use your own brand photos and videos first;
  - a music track (used only if its rights are confirmed);
  - extra 9:16 placements to resize to.

The estimated media cost is shown next to **Start video**, before anything starts.

The API still accepts images, carousels, LinkedIn and any duration from 5 to 180 s, as before.

**The pre-start check** (`studio.preflight`) runs as you change the form and again when you press Start. It uses the same provider-selection code as production, so the check and the real run can't disagree.

| Check | Result if it fails |
|---|---|
| A text AI model is configured (ideas, scripts, critique) | **Missing**: blocks the start |
| The placement exists | **Missing** |
| Images or carousel → an image provider has a key | **Missing**, plus a box to paste the key and a "Get a key ↗" link |
| Short video → a video provider has a key | **Missing**, plus key boxes |
| Voiceover → a voice provider has a key | **Missing**, plus key boxes |
| Video or voice-over → a duration is set | **Missing** |
| Video → FFmpeg is installed (it joins clips and adds the voice and captions) | **Missing** |
| No video → FFmpeg is installed (for exact cropping) | **Note** only |
| A fallback provider would be used only because the preferred one has no key | **Note**, plus a box for that key (ElevenLabs), or the Higgsfield CLI setup steps and a **Check again** button |
| Video on Higgsfield (your subscription) | **≈ N credits (you have M)**. **Missing** when your balance is below the estimate; **Note** when the estimate is above your credit cap or Higgsfield hasn't given a cost yet |
| Video without voice-over | **Note**: "spoken lines will only be captions" |
| Music file is not rights-confirmed | **Note**: it will be left out |
| Estimated media cost is above your cap | **Note**: it will pause at the cap and ask |
| A chosen provider **rejects its saved key** (checked with a free request: list models, or look up a job that doesn't exist; Higgsfield is checked with `higgsfield account status` instead) | **Missing**, plus a box for a working key. Only a clear "invalid key" answer blocks; an outage or timeout never does. Results are cached for 15 minutes. |

**Which provider is picked** for each kind is the first one with a key, in this order:

| Kind | 1st | 2nd | 3rd |
|---|---|---|---|
| Image | OpenAI **gpt-image-1** | Google **Imagen 4** | — |
| Video | Higgsfield **Seedance 2.0** through the Higgsfield CLI, on your subscription credits (4–15 s per clip, can use reference photos) | Google **Veo 3** (≈8 s per clip) | — |
| Voice-over | **ElevenLabs** | OpenAI **TTS** | — |

If you pick a default provider for a kind in Settings, that one wins. **ElevenLabs only makes the voice.** It never makes pictures or video.

Under the form you always see a line like *"Ready. Will use Video: Higgsfield video (your subscription) · Voice-over: ElevenLabs · media ≈ $0.10 · ≈ 60 Higgsfield credits (you have 412)"*.

### Higgsfield through your subscription (one-click connect)

Higgsfield video runs through **Higgsfield's official connector** (its MIT-licensed CLI, `@higgsfield/cli`) on your own computer, signed in with your Higgsfield account. It uses your **subscription credits**, not API billing. There is no Higgsfield API key in Ovelle any more; a key saved by an earlier version is deleted on start.

**Connecting takes no terminal.** The connector is installed with Ovelle (`npm install` adds it as a pinned optional dependency; its installer downloads Higgsfield's release from GitHub and checks it against the checksums it ships). Then:

1. Settings → Providers → **Media** (or the New video panel) → **Connect Higgsfield**.
2. Higgsfield's sign-in page opens in your browser. Sign in and approve. (If no window opens, use **No window? Open the sign-in page**. The link is only ever Higgsfield's own `*.higgsfield.ai` page.)
3. If your account has one workspace, Ovelle uses it. If it has several, pick one and press **Use this workspace**.
4. The card shows **Connected · plan · credits left**. **Disconnect** signs this computer out (`higgsfield auth logout`).

Behind the button, Ovelle runs `higgsfield auth login` (OAuth 2.0 with PKCE; the browser hands the approval back to the connector on a `localhost` address), then `workspace list` / `workspace set`. The sign-in token stays in the connector's own file on your computer. Ovelle never runs `higgsfield auth token` and never sees your password. The sign-in waits at most 5 minutes, and **Cancel** stops it. The connect, workspace, cancel and disconnect endpoints need a JSON body and Ovelle's own origin, so a web page on another site can't trigger a sign-in or sign-out. They are refused on the hosted server.

If you'd rather use a copy you installed yourself (`npm install -g @higgsfield/cli`), that works too. Ovelle looks for `OVELLE_HIGGSFIELD_CLI` (an absolute path) first, then the copy installed with Ovelle, then `higgsfield` / `higgs` on your PATH.

What Ovelle runs, and what it never does:
- `higgsfield account status --json` to see whether you're signed in, your plan and your credits (free); `higgsfield generate cost` for the credit cost of each clip length (free); `higgsfield generate create seedance_2_0 … --json` to start a clip, with your product photos and a frame of the first shot as `--image-references`; `higgsfield generate wait <job id>` until it's done.
- The job id is saved the moment Higgsfield accepts the clip, so a crash or restart **waits on the same job** instead of paying again.
- It runs the program directly (no shell), with a short list of environment variables (PATH, home, temp, locale, proxy and certificate settings, and Higgsfield's own settings). Your other API keys, Ovelle's master key and sign-in secrets are not passed to it. It never reads or stores the CLI's sign-in token. It runs the connector installed with Ovelle by its full path, or a program called `higgsfield` / `higgs` on PATH, never a bare `hf` (another tool also installs a program called `hf`). Set `OVELLE_HIGGSFIELD_CLI` to an absolute path to pick a specific copy, `OVELLE_HIGGSFIELD_VIDEO_MODEL` to use another Higgsfield video model, and `OVELLE_HIGGSFIELD_RESOLUTION` (`480p`, `720p` or `1080p`, default `1080p`) to make clips at a lower resolution, which costs fewer credits.
- The finished clip is downloaded from a public https address only, with no credentials sent.
- **Hosted (multi-user) Ovelle uses a different route, below.** The local connector's sign-in belongs to one computer, so the hosted server never runs it.
- **Run Ovelle directly (`npm start`), not in Docker, to connect Higgsfield.** The sign-in hands the approval back to a `localhost` port inside the program, and a container's port isn't your browser's localhost.
- **Not yet tried against a real Higgsfield account from this build.** The sign-in, workspace and status steps were tested with Higgsfield's real program up to the browser sign-in page and with a stand-in for the rest.


### Checking a script before spending credits

`npx tsx apps/runtime/scripts/scriptQuality.ts --provider <groq|openai|gemini|anthropic> --model <id> --brand … --idea … [--send]` (with that provider's key in the environment) writes one idea through the real script tournament and critique, prints the script, the attention checklist, and, with `--send`, the exact prompt, length, aspect ratio and credit cap handed to Higgsfield for each shot. A stand-in Higgsfield records the requests; no video is made and no credits are used. The look block of every shot prompt follows a light the script names (for example "morning light"). `tests/scriptToHiggsfield.test.ts` checks the same hand-off with a scripted model.

### Higgsfield on a hosted Ovelle (sign in once, no terminal)

On a hosted deployment **Connect Higgsfield** sends the user straight to Higgsfield's own sign-in page (OAuth 2.1 with PKCE, through Higgsfield's MCP server at `mcp.higgsfield.ai`). The user approves there once; Higgsfield sends the browser back to `${OVELLE_PUBLIC_URL}/api/studio/higgsfield/callback`, the connection is saved, and the card shows plan and credits.

- **Set `OVELLE_PUBLIC_URL`** to the public https address. The callback is derived from it; without it the card says the hosted connection is not set up and nothing starts.
- **Stays signed in.** Ovelle stores Higgsfield's refresh token (encrypted with AES-256-GCM, per user database) and renews the access token silently, so the user is not asked again. They are asked again only if Higgsfield revokes the grant, the refresh token expires (its lifetime is Higgsfield's choice and not published), or they press Disconnect. Disconnect also asks Higgsfield to revoke the tokens.
- **Each user connects their own Higgsfield account.** The pending sign-in is bound to the signed-in Ovelle user who started it (single-use `state`, 10-minute limit, PKCE verifier kept only in memory).
- **Tokens cannot be narrowed.** Higgsfield grants only `openid email offline_access`, so the token could reach every tool the server has. Ovelle's own code allows exactly nine tools (balance, workspaces, models, cost estimate, generate, job status, import) and never sends the billing switches.
- **How a clip is made on the hosted app.** Higgsfield first quotes the exact request (free). Ovelle refuses to start if the quote is above the credits you approved or your balance. It then generates by sending **only that quote reference**, saves the job id at once (a restart waits on the same job and never pays twice), waits for the result and downloads it through the same safe-download and media checks as every other provider. Billing switches are never sent. **Text-to-video only for now**: reference photos need a public link, which a private server does not have, so they are not sent (the job's record says how many were left out).
- **Not yet seen from Higgsfield:** the exact reply of its generate and job-status tools (where the job id and the video link sit) has not been observed, because that needs one paid clip. Ovelle reads them defensively and stops with a clear message if they differ. One 5-second test clip (about 35 credits) is the planned check.
- **Not yet run against live Higgsfield or a live Clerk session.** Tested with a stand-in Higgsfield server. Higgsfield's terms for third-party apps acting on users' accounts have not been read; email support@higgsfield.ai before a public release.

**Money protections in credits.** The approval card shows *"Higgsfield credits ≈ N for K clips (you have M)"*, from Higgsfield's own cost check. Start is blocked when your balance is below the estimate. Under Advanced you can set a **Higgsfield credit cap** per video: before each clip, Ovelle reads your balance and that clip's cost again and holds the credits in the spend ledger, in the same database step as the dollar caps. If the clip would go over the cap, the project pauses and asks you (approve raises the cap to 1.5×); if your balance is too low, that clip stops with "Not enough Higgsfield credits… nothing was charged" and you can top up and press **Retry failed parts**. With a cap set, a clip whose cost Higgsfield won't tell us is not started. Dollar caps still apply to everything else (models, images, voice-over). The ledger records Higgsfield's estimate; your Higgsfield account shows what was actually used.

When anything is missing, Start stays disabled. The server also refuses to create the project, so **nothing runs and nothing is spent**. A key you paste in the panel is saved to the same secret store as Settings → Integrations, and it's never shown again.

---

## Step 1 — Project created

`studio.create()`:
1. Validates the request: the placement matches the platform, the extra placements exist, video or voice has a duration, and any reference or music files belong to this brand.
2. Runs the **same pre-start check again** on the server.
3. Saves the project (status `queued`, stage `brief`) and creates a workflow record (for traces and the office).
4. Sets the **budget cap**: yours, or the default from Settings.
5. Uses an **idempotency key** so a double-click or a retried request returns the same project instead of making two.
6. Queues the background job **`studio.plan`** (up to 2 attempts, 20-minute limit).

The job queue saves **checkpoints**. If the app restarts mid-way, the job carries on from the last finished step and doesn't redo or re-pay for anything.

---

## Step 2 — Evidence pack (no AI call)

Status **`gathering`**. Noah collects and checks (`gather()`). This step makes no AI call. It only reads what Ovelle already knows about the brand:

| Source | What's taken |
|---|---|
| Research facts (Research Center) | Up to 24 **grounded** facts most relevant to your brief. Ranked by word overlap plus meaning similarity, so "busy mornings" also finds "no time before work". Trend facts get a small boost. Hypotheses are excluded. |
| Knowledge graph | Up to 8 **evidenced trends**, with source and date |
| Your comments | Up to 6 comment **themes**, with counts and sentiment |
| Comment mining | Top audience **pains, questions and objections** |
| Competitors | Up to 5 **confirmed** competitors |
| Your performance | Up to 5 **learnings** from your own posts |
| Brand library | Names of your photos and videos (so ideas can use them) |

Each item gets an id (`F1`, `F2`, …) so ideas and scripts can **cite** it.

**Prompt-injection protection.** Any third-party text that looks like instructions (for example "ignore previous instructions") is **withheld** from every prompt and logged as a security event. Everything else is fenced as untrusted data. All prompts tell the model never to follow instructions found inside evidence.

**Gaps** (for example "no research yet" or "3 items withheld") are recorded and shown in the final report. If there's no evidence at all, the team says so and ideas rest on the brand profile only. **Running research on the brand first makes everything after this step better.**

---

## Step 3 — Wide ideas (1 AI call)

Status **`ideating`**, stage `concepts · wide`. **Mira** asks the model for about 20 rough concepts. Each has:
- a title;
- an angle;
- a hook (the first line or first 2 seconds);
- an archetype, such as myth bust, tutorial, day in the life, founder POV or ASMR;
- a tone and a visual;
- the evidence ids it relies on.

The prompt includes:
- your brand profile, tone and **restrictions** ("NEVER mention…");
- the brief, platform, placement, deliverables and duration;
- your recurring **feedback**, your **post history** and **reference** posts;
- the evidence pack;
- your last hooks, so it doesn't repeat them;
- the archetypes you used recently, so it leans towards others.

It's told to spread ideas across archetypes (at most 2 each), cite only real evidence, never invent statistics or quotes, and never promise reach or virality.

**Robust reading of the reply.** Weaker models often return broken JSON. Ovelle repairs common mistakes itself. If that fails, it asks the model to fix its own reply, then tries once more fresh. Only then does it fail with a readable message that names the step.

---

## Step 4 — Rule scoring and filters (no AI call)

Every idea is scored by **transparent rules** (`scoreConcepts`). You can see each line in the UI.

| Line | Weight | How it's scored |
|---|---|---|
| Evidence | 25 % | 3 or more valid citations is best; invented citation ids are dropped and counted |
| Brand fit | 20 % | Overlap with your brand profile; **0 if it touches a restricted topic** |
| Novelty | 15 % | 1 − word overlap with your closest earlier idea |
| Format fit | 10 % | For example, a motion-heavy idea scores low when you asked for a still image |
| Claim safety | 10 % | Low for promises or absolutes ("guaranteed", "will go viral", "cures"…) |
| Your history | 10 % | How that archetype or hook style did on your own accounts |
| Your feedback | 10 % | Penalised if close to ideas you rejected; rewarded for archetypes you approved |

**An idea is dropped** when it:
- contains instruction-like text;
- uses a restricted topic;
- is a near copy of one of your reference posts;
- overlaps more than 55 % with an earlier idea;
- resembles something you turned down;
- would be a third idea with the same archetype.

If nothing survives, the project fails with "Every proposed concept was rejected… try a different brief".

---

## Step 5 — Rubric judge (1 AI call)

Stage `concepts · judging`. **Ava** scores every surviving idea from 1 to 10 on hook, originality, brand fit, evidence, feasibility and audience.

The final score is **60 % rules + 40 % judge**. If the judge call fails, ranking uses the rules only and says so. The **top 3 with different archetypes** are shortlisted.

---

## Step 6 — Develop the top 3: 10 hooks each (1 AI call)

Stage `concepts · hooks`. **Mira** tightens the angle and visual of each shortlisted idea and writes **10 different openings**: a question, a number, a bold statement, POV, myth, mini-story and direct address.

Each hook is scored by rules:
- length (4–12 words is best);
- specificity;
- novelty against your past hooks;
- fit with your **brand voice** (learned from your real posts once there are 5 or more);
- your history.

Hooks with unsupported claims are heavily penalised. The best hook is kept. If this step fails, the original hooks are kept and the project continues.

---

## Step 7 — Pick the concept (no AI call)

**Mira** selects the highest-scoring shortlisted concept (the hook score breaks ties), records it in the **knowledge graph**, and moves on to the script.

---

## Step 8 — Script and critique loop (max 3 rounds)

Status **`scripting`** → **`critiquing`**.

**Mira writes the script** as a list of **timed beats**. Each beat has a start and end second, what we **see**, the **voice-over** and the **on-screen text**. She also writes the caption, hashtags, call to action and a detailed **image/video prompt** for the key visual.

For a 20 s Reel:
- the beats must run exactly 0 → 20 s;
- the voice-over must be at most **50 words** (2.5 words per second);
- the hook must land in the first 3 seconds (5 s for demos and YouTube videos over a minute);
- only facts from the evidence may be used;
- she follows the **script craft rules** in [SKILLS.md](SKILLS.md): one viewer and one promise, one structure, the topic named in the first line, a hook that works muted, a re-hook in the middle of longer videos, beats linked by "but" and "so", visuals written as real filmable footage, and an ending on the payoff.
- the caption and hashtags must fit the platform's limits.

Still images and carousels get one beat per frame and no voice-over.

**Ava critiques it** in two layers:
1. **Automatic rule checks.** These are always applied, even if the AI reply is unreadable:
   - beats line up with the duration and don't overlap;
   - the voice-over isn't too long;
   - the **script craft checker** ([SKILLS.md](SKILLS.md)): words per beat, hook timing and warm-up openers, on-screen read time, beats longer than one clip, missing visuals, machine phrasing ("game-changer", "it's not X, it's Y"), long sentences, "and then" chains, a clear action for product videos, no outro;
   - caption length and hashtag count are within limits;
   - no **restricted topics**;
   - no absolute or promissory claims;
   - **every number appears in the evidence**;
   - every health, money or comparison claim is supported (otherwise it's a **blocker**);
   - platform policy is respected: engagement bait, giveaways without rules, undisclosed partnerships, personal-attribute targeting, before/after in health or beauty.
2. **Ava's written review**: off-brief, off-brand, weak hook, unclear CTA, generic. She also works through a fixed checklist and quotes the beat for each problem: inventions, a hook that does not work muted, beats that could be cut, lines nobody would say out loud, and shots an AI video model can't make in one clip.

Every script also gets an **attention checklist** (hook by 3 s, works muted, topic in the first line, product by 5 s for ads, natural pace, a new picture every few seconds, a re-hook, ends on the payoff, one action, sounds human, a reason to save or send). It is shown under the script, on the approval card and in the report. It is a checklist, not a prediction of views.

If any **blocker** or **major** issue is found, Mira revises with the full list, and that counts as the next round. After **3 rounds** the latest version goes to you anyway, with the open issues listed. It never loops forever. An example is the *"Voice-over is 64 words ≈ 25.6s — longer than 20s"* line you saw.

---

## Step 9 — Your approval (before anything paid)

Status **`awaiting_approval`**. Mira posts an approval card. It contains:
- the chosen concept, and the script version with the number of critique rounds;
- the **production plan, slot by slot**, for example "2 × video via Higgsfield video (Seedance 2.0) (≈ $0.10 per second)", "audio via ElevenLabs", "video: assembled locally with FFmpeg from the clips, voice-over and burned-in captions (free)", "slide-2: your asset *photo.jpg* (free)";
- the **estimated media cost**, plus up to 1 automatic re-generation per slot that fails the vision check, and what's been spent so far;
- **unresolved issues**;
- **blocked claims**, if any;
- **policy notes**, for example "turn on Instagram's AI info label" when AI video or voice is used.

**Your choices:**

| You press | What happens |
|---|---|
| **Approve** | If any unsupported claim remains, the approval is **automatically turned into a revision**, so unsupported claims never reach production. Otherwise the `studio.produce` job starts. |
| **Request changes** (with a comment) | Mira revises using your note. It counts as a round, and the limit is 3 rounds in total for the project. |
| **Switch concept** | Pick one of the other two shortlisted ideas. A new script is written and reviewed. |
| **Reject** | The project ends as `rejected`. |

Every decision is saved as **feedback**: approved, changes plus your note, switched or rejected. That feedback shapes the scoring and prompts of future projects.

---

## Step 10 — Production (paid calls happen here)

Status **`producing`**. **Leo** works through the plan. The approval is checked again: if the script or concept changed after you approved, production **refuses** to run. If a provider or its estimated price changed (for example you added a key, so a different provider would now be used), nothing is generated and you get a **new approval card** naming the change.

**How the plan is built** (`productionPlan`):
- **Single image** → 1 image slot.
- **Carousel** → 3 slide slots (one per beat).
- **Short video, one shot per beat** (the default from the New video screen) → one clip per beat of the script, each as long as its beat (within the provider's 4–15 s on Higgsfield). The shortest neighbouring beats are merged until there are at most 8 clips. Before the script exists, the estimate assumes a shot every 4 seconds. From the second clip on, a frame from the first finished clip is sent as the last reference image, so the person and place carry over.
- **Short video, fewer longer shots** (or requests made through the API without `shots`) → clips. The number of clips is total ÷ the provider's maximum clip length, at most 4. For example:
  - 20 s on Higgsfield (15 s max) → **2 clips of 10 s each**;
  - 20 s on Veo (8 s) → 3 clips.

  Each clip uses its own beat's visual, and the total is shared out evenly, so you don't pay for footage that gets cut. A final **assemble** slot is added.
- **Voiceover** → 1 audio slot that reads the script's voice-over lines.
- **Extra placements** → resize slots.

**For each slot, in order:**
1. **Your own assets first.** If *use my assets* is on and a photo or video in your brand library matches the shot (by filename and tags), it's used **for free** and cropped to size.
2. **Money is reserved before every paid call.** The estimated cost is written to the spend ledger as a *reservation* in the same database step that checks the project and monthly caps, so two projects running at once can't both slip under the cap. If a cap would be crossed, Leo **pauses** (status `paused_budget`) and asks: approve to raise the cap and continue where it stopped, or reject to stop and keep what's made.
3. **Generate** with the chosen provider.
   - **Reference images:** your reference photos plus the first generated key visual, so later shots keep the same look. These are sent to providers that support them.
   - The prompt is the beat's visual plus style, tone, "same look across every shot", **no text, logos or real people**, your restrictions, and the project's **look bible** ([SKILLS.md](SKILLS.md)): one light, one palette, one camera character, the same person or hands in every shot, and realism notes so it looks filmed rather than generated. Leo posts the look in the activity feed when production starts.
   - Every paid request carries an **idempotency key** (project + slot + attempt), and the provider's job id is saved the moment it's accepted.
   - **Higgsfield (CLI) / Veo:** the request is submitted, then waited on or polled until done. If Ovelle stops mid-generation (closed, crashed, restarted), the next run **picks up the same provider job** instead of paying for a new one. A shutdown no longer cancels a paid job. Filtered or failed generations are reported and aren't charged.
   - **Providers that give no job id** (OpenAI, Imagen, ElevenLabs): if Ovelle stopped mid-call, we can't know whether it was billed. The project pauses (status `paused_confirm`) and asks *"Make this part again? It may already have been charged"*. Approve to pay again, reject to skip that part.
   - The returned file is checked: an empty file, an error page or the wrong kind of file (an image where a video was promised) is a **failure**, not an asset. Audio and video must have a readable length. Downloads only come from public https addresses.
   - The result is **cropped to the exact placement size** with FFmpeg.
4. **Vision check (Ava).** A vision model looks at the image, or 2 frames of a clip. It checks for unwanted text or logos, malformed hands or faces, recognisable real people, restricted topics, signs it looks generated (waxy skin, fused fingers, warped lettering, a CGI sheen), and whether the result matches the intent. From the second shot on, it also compares the shot with the first accepted shot of the post: a different person is a major issue. If it fails, **only that slot is re-made**, with the problems added to the prompt (1 retry by default). If there's no vision model, the slot is marked **"not checked"**, never "passed".
5. **The reservation is settled**: *charged* when the file is stored; *released* when the provider clearly refused (bad key, quota, rejected prompt, filtered); *unknown* when it's unclear (timeout, lost connection). Unknown still counts toward your caps, to be safe. On retry or resume, finished slots are **never paid for twice**.

If a slot fails, Leo says why in the activity feed and moves on. The report shows it.

---

## Step 11 — Assembly (free, local)

FFmpeg joins everything into **one video at the exact size**:
- the clips (or your own photos as gentle zoom scenes), in beat order;
- **scenes re-timed to the real voice-over length** (normally between 80 % and 115 % of the requested duration). **Speech is never cut off:** a voice-over that is too long is sped up by at most 12 %, and if it still doesn't fit, the video runs longer and the report says so (shorten the script for an exact length);
- the **ElevenLabs voice-over**;
- your **music**, if its rights are confirmed. It's ducked automatically under the voice;
- **burned-in captions**: each beat's on-screen text, or its voice-over in chunks of up to 6 words.
- **Word timing (ElevenLabs):** the voice-over comes back with the time of every word. When the words match the script, cuts and captions follow the real word timings instead of an estimate. With one shot per beat, each clip covers its own beats; a clip a little too short is slowed by at most 25 %.
- **Loudness:** the final mix is normalised to −14 LUFS, the level the platforms play at.

---

## Step 12 — Resizes and QA

- Each extra placement is made by cropping the finished video or image.
- **QA** (status `qa`) runs with no AI call. For every finished file it checks:
  - the file exists and isn't empty;
  - it's **exactly** the placement size;
  - the duration is right (the voice-over isn't more than 10 % over; a video much shorter than the script is flagged);
  - the vision-check result.
- The policy check runs again on the final media, for example the AI-label reminder.

---

## Step 13 — Report

Status **`completed`**. The report includes:
- how many assets were produced, at what size, and how many script rounds there were;
- which were vision-checked;
- any **missing keys**;
- the selected concept and the **evidence it cites** (with links);
- gaps, the critique history, and unresolved issues;
- every asset with its provider and QA result;
- the number of model calls, model cost and media spend;
- the caption, hashtags and claim findings;
- policy notes and the **AI disclosure line**.

**No performance prediction is made.** The report says results will be measured after publishing.

---

## Step 14 — Edit in plain words (optional)

Type something like *"make the hook punchier"* or *"shorten the voice-over"*.
- Only the parts the instruction is about are rewritten. Everything else is kept word for word.
- The rule checks run again, and the edit is remembered as feedback.
- If the project is waiting for approval, the old card is replaced by a new one.
- If it's **completed**, only the affected media is marked stale and re-made, after a **new approval**:
  - a change to the voice-over or timing → the voice and video;
  - a change to the visual → the images and clips;
  - a change to the caption only → no new media.

---

## Step 15 — Publishing (second approval)

1. **Send to calendar** turns the project into a **draft**: caption plus hashtags, script, shot list and format. Zernio needs a **public https media URL**, because local files can't be posted, and the draft's QA tells you if it's missing.
2. Pick an **authorised account** (connected through Zernio) and a time. The draft must pass QA, and the account's platform must match.
3. **Publish approval:** you approve the exact caption, account and time.
4. The publish job checks **again** at send time:
   - the approval is still valid;
   - the draft **hasn't changed** since you approved it (by fingerprint);
   - the account is still authorised.
   It then calls Zernio with an idempotency key, so a retry can't double-post. Temporary errors are retried up to 4 times. Permanent ones (auth, bad request) stop immediately.
   - If the connection drops or times out **after sending**, the post is marked **"Checking if it went out"** (`unknown`), not failed. The retry uses the **same** idempotency key; if Zernio answers "duplicate" with the original post id, Ovelle records the post as scheduled (*the earlier attempt went through*) and never posts again. If it still can't confirm after 4 tries, it stays `unknown` and asks you to check the account before posting again.
5. The result (scheduled, published, partial or failed) and the post link are saved, and result collection is scheduled.

---

## Step 16 — Results feed back in

- Metrics from connected accounts are stored as snapshots over time.
- Each post is **normalised against its own account's baseline**, the median engagement rate. This makes accounts and platforms comparable.
- **Learnings** are derived only with at least **5 posts** per group, and are worded as correlations, not causes. For example: "carousel posts have a median engagement index of 1.35× their baseline (n=6; a correlation, not proof of cause)".
- Learnings flow into the **next project's** evidence pack and history scoring. Turning one into a brand guideline needs **your approval**.

---

## When web search is blocked

- Search tries engines in order: the one chosen in Settings → Tools, then any other you have set up (Brave or Tavily with a key, SearXNG with a URL), then free ones that need no key: DuckDuckGo, DuckDuckGo Lite, Wikipedia and Reddit. One that rate-limits or fails rests for a minute and the next answers. Results are real links from whichever engine answered.
- If every engine fails, research says so (with each engine's reason) and nothing is made up. A Brave or Tavily key is the reliable fix.
- "Research it for me" also reads the brand's own website first (no search needed) whenever nothing from it is known yet, so product facts are grounded even when every search engine is blocked.

## When your Higgsfield plan does not include a model

- Higgsfield does not say which plan a model needs, but refuses one your plan lacks at once and free of charge ("Pro" or "Ultimate" plan required). Ovelle then tries the next model, best first: Seedance 2.0, Seedance 2.0 Mini, Kling 4.0 Flash, Kling 3.0 Turbo, Kling 2.6, Wan 2.6, MiniMax Hailuo, Veo 3.1 Lite, Grok Video 1.5 Lite, Muse Video 2.0. Refused models are remembered until you sign out.
- If a model refuses a value (Seedance 2.0 Mini allows only 480p or 720p), Ovelle uses the best allowed value, remembers it for that model, and sends again. Clips are scaled to the final size during assembly.
- Before each clip is sent, its price on the chosen model is checked against the credits you approved; a clip priced above them is not sent.
- Pin a model with `OVELLE_HIGGSFIELD_VIDEO_MODEL` to turn this off (a pinned model's refusal is reported as is).

## When an AI model is rate-limited

- Every AI call goes through a chain: the model you picked for the job, the agent's model, your default, your fallbacks, and then every other model you added that can write (guard, speech and embedding models are never used to write). Spending caps apply to each call.
- A short limit ("try again in 8s") is waited out on the same model. A long one (more than 30 s, such as a per-day limit) pauses only that model for as long as the provider says and moves the call to the next model at once. The provider's other models keep working.
- A per-minute or per-day `429` is a rate limit, not an empty account, even when the message links to a billing page (Groq does). Only real quota or credit errors pause the whole provider.
- If every model in the chain is rate-limited at once, the project waits (15 s to 5 min, as the provider asks) and resumes by itself, up to 5 times, from where it stopped: research already done, stored ideas and judgements are reused. The project shows `waiting · every AI model is rate-limited, resuming in …`. After 5 waits it fails, and **Retry** still carries on from the same point. If it stopped during the three-script comparison, the three scripts are written again.
- **Models are found for you.** Give a Groq key or connect Ollama, and Ovelle lists that provider's models, keeps the ones that can write (guard, speech, embedding and tool-only models are left out), and adds the strongest few (up to 6) to the chain. This happens when you add the provider, when you change its key, when you connect Ollama, and each time Ovelle starts. If your default model cannot write (for example a prompt-guard model), the strongest writer becomes the default. Models you added yourself are never removed. Paid providers (OpenAI, Anthropic, Gemini, OpenRouter, other endpoints) are not filled in automatically, so nothing starts spending on its own: choose their models yourself. Each Groq model has its own limits, so several Groq models plus a local Ollama model give the most room.

- A model that gives no answer within the time limit (for example a large local model on a laptop) is tried once, then rested for 10 minutes while the next model answers. A slow local model rests for 30 minutes together with its copies at other context sizes (for example `qwen2.5-coder:32b-128k`), and the next local model, largest first, answers instead. The last model in the chain keeps its normal retries.

## Status reference

| Status | Meaning |
|---|---|
| `queued` | Created, waiting for the job to start |
| `gathering` | Building the evidence pack |
| `ideating` | Wide ideas → judge → hooks → pick |
| `scripting` / `critiquing` | Script rounds (up to 3) |
| `awaiting_approval` | Waiting for you; nothing paid yet |
| `producing` | Generating media (paid) |
| `paused_budget` | Hit a cap; waiting for your decision |
| `paused_confirm` | Stopped mid-way through a paid call that may already have been charged; waiting for you to say make it again or skip it |
| `qa` | Final checks |
| `completed` | Done; the report is ready. If some parts failed, **Retry failed parts** re-makes only those (optionally with another provider) after a new approval showing the cost. Declining keeps the project as it was. |
| `failed` | Stopped with a readable reason. **Retry** continues where it stopped: if it failed during production, it carries on under the same approval and skips finished parts; otherwise it re-plans and keeps the chosen concept. A project left "working" by a crash is marked failed automatically within 2 minutes, so it never looks stuck. |
| `rejected` | You rejected it, or the 3-round limit was reached with changes still needed |
| `cancelled` | You cancelled it, or stopped at a budget cap |

---

## Where your money is spent

| Step | Cost |
|---|---|
| 0–1 Check and create | Free |
| 2 Evidence | Free (no AI) |
| 3, 5, 6 Ideas, judge, hooks | 3 text-model calls (plus repair calls if a reply is broken) |
| 8 Script and critique | 2 text-model calls per round, at most 3 rounds |
| 10 Production | **Paid media**, only after your approval, checked against your caps before every call, plus vision-check calls |
| 11–13 Assembly, resize, QA, report | Free (local FFmpeg) |
| 15 Publishing | Through your Zernio plan |

Media cost figures are **estimates**. Higgsfield is counted in credits from its own cost check, not in dollars. Providers don't report the exact charge back, so the ledger records the estimate per call with its status (reserved, charged, released, unknown).

---

## Worked example: Lumen & Leaf, 20 s Reel

**Brief:** "A short Reel for Yuzu Morning: the 3 PM work break." Instagram Story/Reel (1080×1920), Short video + Voiceover, 20 s. The Higgsfield CLI is signed in and the ElevenLabs key is set.

1. **Check:** "Will use Video: Higgsfield video (your subscription) · Voice-over: ElevenLabs · ≈ N Higgsfield credits (you have M)". The ElevenLabs key is checked with a free request and Higgsfield with `account status`; a rejected key or too few credits blocks Start.
2. **Evidence:** facts from the site, for example zero sugar, 12 cal, 20 mg caffeine, 14-hour cold brew, ₹179 a can, "bright, citrusy". There are no comments or performance data yet, and that's listed as a gap.
3. **Ideas:** about 20. Some are dropped (repeats, a third idea of the same archetype). The judge ranks the rest, and the top 3 are, for example, a *founder POV*, a *myth bust* ("afternoon slump = more coffee?") and a *day in the life*.
4. **Hooks:** 10 each. The best is kept, for example "3 PM. Your second coffee isn't the only option."
5. **Script v1:** 4 beats across 0–20 s and about 48 words. The rule check flags "Numbers not found in the evidence: 40%" (a major issue) → **v2** removes the figure and passes. Minor notes, such as a slightly long first beat, are shown to you but don't force another round.
6. **Your approval:** "2 × video via Higgsfield video (your subscription) (≈ N credits) · audio via ElevenLabs · video: assembled locally with FFmpeg from the clips, voice-over and burned-in captions (free)". The policy note says to turn on Instagram's AI info label. You press **Approve**.
7. **Production:** clip 1 (10 s) and clip 2 (10 s) are generated, each vision-checked, and the voice is generated by ElevenLabs.
8. **Assembly:** a 1080×1920 MP4 with the voice and captions, re-timed to the real voice length.
9. **QA and report:** size ✓, duration ✓, vision ✓. The caption and hashtags are ready.
10. **Send to calendar** → add the public media URL → **publish approval** → Zernio schedules it → metrics come back later.

---

## Known limits (honest list)

- **The Higgsfield CLI integration has not been run against a real Higgsfield account.** It was tested with a fake CLI only: this build environment can't reach Higgsfield's servers. The CLI's JSON output is not a published contract, so Ovelle reads job ids, statuses, result links, credits and costs defensively; if your CLI version prints them differently, the setup check or the first clip will say so. Try one short video first.
- The ElevenLabs integration has been tested against fake servers only. It hasn't been run against the live API yet. The same is true of the free key checks run before Start, the ElevenLabs word timings and the premade voice ids offered on the New video screen.
- Seedance 2.0 is the default Higgsfield model (`OVELLE_HIGGSFIELD_VIDEO_MODEL` changes it). Higgsfield images and voice are not used.
- **Fit to my Higgsfield credits** (on by default; `fitToCredits` in the API): when the planned clips would cost more credits than the account has, Ovelle plans as many 5-second clips as the credits cover (at least one) and spreads the script's beats over them in order. Each clip plays on and loops across its beats; the full voice-over and captions are kept. The approval shows the fitted clips and credits, and the clip count is fixed when you approve, so it cannot shrink as credits are spent. If not even one clip fits, the project cannot start.
- Credits in the ledger are Higgsfield's estimates; your Higgsfield account is the source of truth for what was used.
- The script comparison ranks scripts by our checks and Ava's judgement. It does not predict views, and nothing here can promise a video will go viral.
- See [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) for what has and hasn't been verified.
- Media cost estimates are approximations.
- The vision check needs a vision-capable model. Without one, media is marked "not checked".
- Publishing needs a public https URL for the media. Ovelle doesn't host files publicly.
- Ideas are only as grounded as the research. With no research run, they rest on the brand profile alone, and the report says so.
- A voice-over that is still too long after 3 rounds is listed on the approval card. Use **Request changes** ("cut the voice-over to 45 words") or **Edit** before approving.

## Video quality safeguards (from the first live video)

- **Same person in every shot.** The look bible names one concrete person (hair, skin, build) for the whole post, and later clips are made from a frame of clip-1. If clip-1 is not ready, the later clips wait (not made, not charged); Retry parts makes them together.
- **No replayed footage.** A clip that covers more time than it lasts is slowed a little (at most 1.5×) and then holds its last frame; it never loops back to its start.
- **No long silent ending.** Without music, the video ends about 1.5 s after the last word. The script check also flags a voice-over that covers less than 70 % of the length, so the writer adds a closing line.
- **Captions on any FFmpeg.** With libass, captions use the subtitles filter; without it, drawtext. Without either (Homebrew's FFmpeg on a Mac), Ovelle draws each caption into a PNG itself from a system TrueType font (Arial Bold on a Mac, DejaVu or Liberation on Linux) and lays it on with `overlay`, which every build has. Set `OVELLE_CAPTION_FONT` to a .ttf if no font is found.
- **Measured loudness and peak.** The final file is measured; if it is more than 0.5 LU off −14 LUFS or its true peak is above −1 dBTP, the gain is corrected under a peak limiter (second live test: −13.0 LUFS with a +0.23 dBTP peak that clips). The measured level and peak are reported.
- **Real product, real label.** Research keeps up to 4 product photos from the brand's own website in the media library, marked *not confirmed*. In the brief (Product photos) the owner confirms them with one click, or uploads their own. Confirmed product photos are sent as references, each shot getting the photo of the product it names (none if that product has no photo, so another can's label is not copied), and the prompt asks for the label to be copied exactly; without any, the prompt keeps labels out of focus instead of inventing text. Nothing unconfirmed is ever sent to a provider.
- **Rebuild for free.** A finished video can be rebuilt from the clips and voice-over already made (Rebuild video in the project, `POST /api/studio/:b/projects/:id/reassemble`, or `node scripts/live-test.mjs --rebuild`). Only FFmpeg runs; it still asks for approval, shown as $0.

## Different, funny, surprising ideas (never the same kind of video again)

The format (archetype: skit, tutorial, day in the life…) says what kind of video it is; the **creative device** says how it surprises. `skills/creativeDevices.ts` lists 15: twist ending, genre misdirection, deadpan absurdity, relatable pain, escalation, the object talks, POV, expectation vs reality, pattern break, mini mystery, seamless loop, role reversal, ad parody, hot take, sensory close-up.

- **Ideation** gives every idea a device and its twist (the turn the viewer does not see coming). A set uses several devices, at most 2 per device, with at least two funny ideas and two with a twist. Devices this brand used recently are offered last, so consecutive projects do not repeat the same kind of video. Device and twist are stored with each idea (migration 18) and shown on the idea cards.
- **Scoring** has a Surprise line (stated twist, known device, not used lately); a mood montage with a slogan and no turn scores 0.1. Evidence no longer dominates (a funny idea needs only the facts it uses). The judge also scores surprise and shareability.
- **The script** must execute the device and land the twist in the last beats; the critic flags a script that flattens it into a mood piece.
- **Consistency** (`skills/consistency.ts`), a major issue each, so the script is rewritten: product attributes exactly as the facts word them (“low sugar” is not “zero sugar”; a claim nowhere in the brief, brand or research is flagged), the time of day the brief names (flavour names such as “Yuzu Morning” are ignored), and the product served the way it really is (no steam or teacup for a cold canned drink).

Nothing here promises reach or virality; these are craft rules. The model matters: small local models write flatter jokes than a large cloud model.
