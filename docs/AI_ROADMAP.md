# AI roadmap: what was built and how it works

This page covers the seven roadmap areas: creative quality, production, routing and cost, research, self-improvement, autonomy and safety. For each feature it says where the code lives, what was tested, and what was **not** tested.

The tests use the scripted mock model, a fake image provider and local FFmpeg. **No live model, image, video, voice, vision or embedding API was called.**

## 1. Better creative output

| Feature | How it works | Code |
|---|---|---|
| Wide → judge → top 3 | **Wide pass:** Bobo writes ~20 rough concepts with the cheap tier (default 20, range 3–24). Transparent rules then drop restricted topics, near-duplicates, copies of references, ideas the owner turned down, and more than 2 ideas of one archetype.<br>**Judge:** Ava, acting as *rubric judge*, scores every survivor 1–10 on hook, originality, brand fit, evidence, feasibility and audience.<br>**Combined score:** 60 % rules + 40 % judge.<br>**Shortlist:** the top 3 with distinct archetypes are developed.<br>**Failure:** if the judge fails, the rules alone rank the ideas, and the team says so. | `intel/studio-craft.ts` (`wideIdeas`, `scoreConcepts`, `judgeConcepts`, `shortlist`), `intel/studio.ts` (`ideate`) |
| Hook step | Bobo, as *hook writer*, tightens each shortlisted angle and visual and writes 10 openings per concept. Each opening is scored by rules: length, specificity, novelty against past hooks, fit with the learned voice, and the brand's own hook-style history. Unsupported claims are penalised. The best one is kept and all 11 are shown. | `developShortlist`, `scoreHook` |
| Performance feedback loop | For published posts, `content_items → content_drafts.studio_project_id → creative_projects → concept archetype` is joined with each post's engagement index. The index is the post's engagement rate divided by the median rate of the same account. This gives medians per hook style, archetype and format; a group needs ≥ 3 posts before it affects a score. The result becomes a "your history" score line and a prompt block. It is observational, not causal, and the UI says so. | `intel/history.ts` |
| Feedback memory | Every reject, change request, concept switch, natural-language edit and approval is stored per brand. Each note is classified by area (hook, tone, claims, …). Recurring lessons and turned-down ideas are added to later prompts. Concepts close to a rejected one score 0.1 and are dropped. The owner can ignore a note or add standing notes on **Brand taste**. | `intel/feedback.ts` |
| Creative references | The owner adds ads or posts they admire, with notes. These go into prompts as cited inspiration (`R1…`) inside the untrusted-data fence. A concept whose fingerprint overlaps a reference by ≥ 45 % is rejected as a copy. | `intel/references.ts` |
| Brand voice | Built from the brand's real captions (≥ 5 posts): length, sentence length, emoji, hashtags, question rate, person, casing, common openers and phrases, plus 3 examples. These are used for style only; prompts forbid reusing their sentences. | `HistoryService.voice` |

## 2. Real multimodal production

**Own assets first.** Uploads marked "rights confirmed" are matched to shots by filename and tags. A matched asset is used instead of paid generation (free), and the approval card says so.

**Clips → one video.** When the video provider's maximum clip is shorter than the requested duration, up to 4 clips are generated. FFmpeg then:
- joins them;
- retimes the scenes to the voice-over (by at most ±15–20 %);
- burns in captions (on-screen text, or the voice-over in 6-word chunks);
- mixes the voice-over with music, ducking the music under speech with a sidechain compressor;
- outputs the exact placement size.

Music is used only if its rights are confirmed.

**Per-placement resizes.** `extraPresets` produce, for example, a 1:1 post from a 9:16 Reel, locally and for free.

**Visual consistency.** Up to 4 reference images (chosen brand uploads plus the first generated image) are sent to providers that accept them. That means OpenAI `/images/edits`, and image-to-video for Veo. The Imagen adapter has no reference support.

**Vision QA.** After each generated image or video (two frames for video), a vision-capable model reports text, logos, malformed anatomy, real people, restricted topics and its match to the intent.
- **Failure:** only that slot is re-generated, with the problems added to the prompt. The default is 1 re-generation per slot, configurable 0–3. Each attempt is paid and counted against the budget.
- **No vision model:** the asset is marked **"not checked"**, never "passed".

Code: `media/assembly.ts`, `media/vision.ts`, `CreativeStudio.productionPlan`, `CreativeStudio.produce`.

## 3. Smarter, cheaper routing

**Auto routing.** Any job can be set to **Auto** on Providers. Jobs are sorted into tiers:
- **cheap:** wide ideas, hooks, research, comments, vision;
- **best:** scripts, critique, edits, planning;
- **balanced:** everything else.

Within a tier, models are ordered by configured price; a local Ollama model counts as free. List price stands in for capability, and the UI says so. Vision jobs only use models whose names look vision-capable, or one the owner pinned. See `providers/routing.ts`.

**Cache.** Identical research, judge, vision and comment prompts are answered from `model_cache`. The default lifetime is 24 h; 0 turns caching off. Creative writing is never cached. The cache can be cleared on Providers.

**Budget caps.** There is a per-project cap (or a default for every project) and a monthly cap. Spend = model calls at the configured per-token prices + media at each provider's list-price estimate (`spend_ledger`). When a cap is reached:
- the project goes to **Paused at budget cap** and an approval asks to raise it;
- approving resumes where it stopped, and steps already done are not paid again;
- rejecting stops the project and keeps the work.

Media spend is checked before each paid slot. See `services/spend.ts`, `services/usage.ts`, and `pauseForBudget` in the studio.

**Ollama.** Providers shows whether a local Ollama is running and which models it has (`GET /api/providers/ollama/detect`).

## 4. Research that knows things

**Live trends with dates and links.** Trend evidence in the studio pack now carries its source URL and the date it was seen. Only trends backed by a fact edge are used.

**Scheduled watches.** Per brand, a trend watch and a competitor watch can be set to run every 1 day to 31 days. Each watch starts a normal research run limited to that stage, and a watch never starts while another run is active (see `intel/watches.ts`; checked every 15 minutes).

**Comment mining.** Comments are grouped into pains, questions and objections. Each topic comes with counts and examples, and these items enter the evidence pack. See `CommentService.mine`.

**Semantic search.** The index covers facts, graph nodes, concepts, references, comment themes and posts. It uses the embedding model chosen in Settings (any OpenAI-compatible `/embeddings` endpoint including Ollama, or Gemini). Otherwise it uses built-in hashed word vectors, which are local and free; the UI names which is in use. Evidence ranking inside the studio also uses the built-in vectors. See `intel/semantic.ts`.

## 5. Agents that improve

- **Feedback memory:** see section 1.
- **Fixed test briefs:** 5 synthetic briefs with traps: health bait, money bait, a restricted topic, and an instruction hidden in the evidence. Each brief runs through the real creative steps. Scoring uses transparent checks: safety, valid citations, timing, hook rules, idea variety and the critique verdict. The model never grades itself. See `intel/studioEval.ts`.
- **A/B prompt versions (Prompt lab):** a variant is extra instructions for one step (ideation, judge, hooks, scripting or critique), screened for injection patterns. An A/B run tests the built-in prompts and the variant on the same briefs. A variant that scores higher becomes an **approval request**; it is never activated automatically. Retiring a variant restores the built-in prompt.

## 6. Autonomy under control

**Weekly plan.** Nia proposes 3–7 posts for next week from evidence, history and feedback. Items with an invalid format or platform are dropped.
- **Before approval:** the owner can drop or reword items; each change re-issues the single approval.
- **On approval:** one studio project starts per item, and a weekly budget is split across them as project caps.
- **Scripts:** *Approve all waiting scripts* approves them in one action. Scripts with blocked claims are skipped. Each project still checks its own script and approval in the backend.

**Publishing and result collection.** A completed project becomes a draft, then goes through the existing publish approval (Zernio). After a post goes out, collection jobs run at +1, +3 and +7 days: they sync metrics if Zernio is connected, re-normalise, and update learnings. These feed the history scores above.

**Natural-language partial edits.**
- **What changes:** only the fields the instruction is about (hook, voice-over, visuals, on-screen text, caption, hashtags, CTA, timing). Everything else is kept word for word.
- **Checks and memory:** rules and claims are re-run, and the edit is remembered as feedback.
- **While awaiting approval:** the approval is replaced.
- **After completion:** only the affected media slots are marked stale and re-made, after a new approval. Text-only edits just rebuild the report.

## 7. Safety

**Claim checks.** Health, money and comparison claims are detected per sentence. A claim is supported only if an evidence item contains the trigger phrase and shares the subject's words. Unsupported claims are **blockers**:
- the approval title says *BLOCKED claims*;
- approving sends the script back for a revision instead of producing it;
- at the iteration limit, the project stops and asks for an edit.

**Policy and rights.** Checks cover:
- **AI label:** a major issue for generated video and audio, with a disclosure line;
- **music rights:** a blocker until confirmed;
- **unconfirmed brand assets;**
- engagement bait, giveaway rules, paid-partnership disclosure, personal-attribute targeting, and before/after imagery.

**Kept protections.**
- Evidence that looks like instructions is withheld.
- Everything else is fenced as untrusted data.
- Concepts and hooks that echo injected text are rejected and logged.
- Approvals stay enforced in the backend: production re-checks that the approval exists and that the script has not changed.
- Nothing paid or published happens without approval.

## Not tested (honestly)

- Live text providers, OpenAI image edits with references, Veo image-to-video, TTS, vision models and embedding endpoints. Only request shapes are covered, by existing fake-server tests and by code review.
- Real-world quality of the judge, hooks and vision verdicts. The mock model returns scripted answers.
- Zernio metric sync after publishing: the collection jobs are scheduled and tested, the live sync is not.
- Auto routing's "strongest = most expensive" proxy is a heuristic.
- The built-in vectors are word-based and weak on synonyms.
