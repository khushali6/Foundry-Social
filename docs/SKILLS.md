# Video craft skills

Ovelle's four teammates use three craft "skills" when they make a post. Each skill is written down as rules and checks in code, not left to the model's taste. Each rule traces to a published source, listed at the end of this page.

| Skill | Who uses it | Where it runs | Code |
|---|---|---|---|
| Script craft | Mira writes to it, Ava checks it | Hooks, script, critique | `apps/runtime/src/intel/skills/scriptCraft.ts` |
| Attention checklist | Everyone sees it | Under the script, approval card, report | `apps/runtime/src/intel/skills/retention.ts` |
| Look bible | Leo generates with it, Ava checks it | Every image and video prompt, vision check | `apps/runtime/src/intel/skills/lookBible.ts` |

The skills are fixed. Owners still choose models, keys and the content type, but cannot add, remove or edit agents or skills. The skills sit on top of everything that was already there: evidence-only facts, claim blocking, platform policy, the UGC honesty rules, exact-plan approval and budget caps all work as before.

## 1. Script craft

**What Mira is told** (added to the hook and script prompts):

- **Hooks.** Each of the 10 openings names the topic or the viewer's problem in plain words and can be said in about 3 seconds. The 10 use different hook types: callout question, payoff first, problem and fix in one shot, misconception, counted promise, confession, warning, test, hidden reason, middle of the story, reply to a real question. Each hook matches how aware the viewer already is. There are no warm-ups ("hey guys", "did you know") and no questions about the viewer's health, body or money.
- **Scripts.**
  - One viewer and one promise, built on one structure: problem → agitate → solve, result first, misconception first, a question ladder, or but/therefore.
  - Beat 1 is the hook. The picture, the spoken line and the on-screen text (8 words or fewer) all say the same thing, and it works with the sound off.
  - The payoff is foreshadowed straight after the hook, and the first value lands by about 5 seconds. Product videos show the product by 5 seconds.
  - Every beat changes something. The picture changes every 2–4 seconds, and no beat is longer than one generated clip (10 seconds).
  - Lines are written for the ear: short sentences, words people say out loud, and no machine phrasing.
  - Videos over 20 seconds turn the story near the middle (the re-hook).
  - The video ends on the payoff, then gives one action. There is no outro.
  - Visuals are written as real, filmable footage: a specific place, one light source, ordinary props. "Cinematic", "epic" and "hyperrealistic" are not used.

**What is checked automatically** (`checkScript`, a TypeScript port of vargHQ's `check_script.py`). These run in every critique round, alongside the timing, evidence, claim and policy checks Ovelle already had:

| Check | Severity |
|---|---|
| A beat has more words than fit its seconds at 150 words a minute (15% grace) | major (minor if just tight) |
| The hook starts after 0 s, or ends after 3 s (5 s for demos and YouTube videos over a minute) | major / minor |
| The video opens with a warm-up ("hey guys", "welcome back", "in this video"…) | major |
| A beat has no visual | major |
| Machine phrasing ("game-changer", "unlock the power", "seamless", "it's not X, it's Y"…) | major if it is in the hook or appears twice, otherwise minor |
| On-screen text needs more time than the beat gives it (0.33 s a word) | minor |
| A beat is longer than one generated clip (10 s) | minor |
| A spoken sentence runs over 20 words; "and then" appears twice or more | minor |
| A product video gives no clear next step in its last two beats; any video ends on an outro | minor |

A major issue sends the script back to Mira with the exact line, as before (at most 3 rounds).

**What Ava checks by reading** (from vargHQ's judge protocol: count and quote, don't rate). Ava reports and quotes each of the following:

- inventions
- a hook that doesn't work muted
- beats that could be cut
- lines nobody would say out loud
- shots an AI video model can't make in one clip

She decides in that order.

## 2. Attention checklist (not a virality score)

Every script gets a yes / not yet / n/a checklist, computed from the script each time it's shown, so it always matches the script on screen. The owner sees it in three places:

- under the script
- on the approval card ("Attention checklist: 9 of 11 passed — not yet: …")
- in the report

| Check | Source |
|---|---|
| Hook lands by 3 s (5 s for demos and long YouTube videos) | TikTok creative best practices; Google ABCD (Attention) |
| Works with the sound off: the opening has on-screen text of 8 words or fewer | Google ABCD |
| Says what it's about in the first line | vargHQ test round: hooks that hid the topic lost |
| Starts without a warm-up | vargHQ checker |
| Product shown by 5 s (ads, UGC, demos) | Google ABCD (Branding) |
| Speakable at a natural pace | vargHQ "fit the clock" (150 wpm) |
| A new picture every few seconds | Google ABCD (more than two shots in the first 5 s); clip length |
| Re-hooks in the middle (videos over 20 s) | vargHQ social reference |
| Ends on the payoff, with no outro | vargHQ social reference (Hoyos) |
| One clear action at the end (product videos, or when a CTA is set) | vargHQ ad reference |
| Sounds like a person, not a template | Wikipedia: Signs of AI writing |
| Gives a reason to save, send or comment | TikTok and Instagram name shares, comments and sends as ranking signals |

**What it is not.** It does not predict views, reach, sales or virality, and the page says so next to every checklist. No checklist can. Platforms weigh how real people respond, and Ovelle only learns that after posting. After publishing, the **Performance** page compares the post's real numbers with the brand's own history, and those results feed back into scoring future ideas. Ovelle never invents those numbers. Ovelle does not collect hold or watch-time numbers today, so it offers no "3-second hold" check.

## 3. Look bible: one theme, filmed not generated

Every project gets one look spec, which is added to every image and video prompt:

- **Light.** One condition. It comes from the concept if the concept names one ("rainy commute" → soft overcast daylight); otherwise it is picked for the project.
- **Camera character.**
  - Product videos (UGC): a phone at arm's length, with slight tremor, an occasional autofocus hunt, mild wide-angle and sensor noise.
  - Other posts: a handheld 35mm-equivalent lens with gentle sway and faint grain.
  - Images get the still-photo version of the same camera.
- **Palette.** Natural, taken from the setting (and the product). It matches the reference images when there are any. No heavy grade.
- **Person.**
  - If someone appears, it is the same ordinary-looking person in every shot. Their age band comes from the audience ("25–34" → late 20s), and they wear one specific piece of clothing.
  - The skin is real: pores, flyaway hair, no beauty smoothing. Every person has exactly two arms and two hands with five fingers each.
  - Hands-only videos get the same pair of hands, with one detail.
- **Realism.** Lived-in surroundings, slightly imperfect framing, physically consistent shadows. No glow, flares, HDR halos, waxy skin or floating objects.
- **Locks.**
  - The same room (UGC), light, palette, camera and person in every shot.
  - In product videos, the product looks the same in every shot and its label is spelled exactly.

The choices are seeded by the project id, so every shot and every re-generation of a project share one look, and the next project gets a different one. Leo posts the look in the activity feed when production starts, and the report repeats it.

**Vision check additions.**

- Ava now also looks for signs that a shot was generated: waxy skin, fused fingers, warped lettering, objects melting together, impossible shadows, a CGI sheen.
- From the second shot on, Ava compares each new shot with the first accepted shot of the post. A different person is a major issue (that slot is re-made, within the approved budget). A different light or palette is a minor one.
- As before, the first generated key visual is also sent as a reference image to providers that accept references.

## 4. Idea refinement and script comparison

Code: `refineIdea`, `compareScripts` and `keepsIdea` in `apps/runtime/src/intel/studio-craft.ts`; `tournament` and `useCandidate` in `studio.ts`.

**Idea refinement ("I have an idea").** Mira first writes down the idea's core and the words that must stay, then writes 5 versions that each change one or two things (a sharper hook, a clearer payoff, a more filmable moment) and say what changed and why. The original idea is kept as a candidate. A version is dropped when Ava scores its faithfulness below 5 of 10, or, when no judge model is available, when it keeps less than a third of the must-stay words.

**Script comparison.** Ideas are cheap to judge from one line, but the script is what people watch, so the top 3 ideas each get a full script before one is chosen. Each script is checked (craft checks and the attention checklist), fixed once if needed, and then ranked by Ava. Language-model judges are known to favour whichever answer they see first ([Zheng et al. 2023, "Judging LLM-as-a-Judge"](https://arxiv.org/abs/2306.05685)), so Ava ranks the scripts twice, in opposite orders, and a win counts only if it holds both times. Otherwise the checks break the tie. The result is labelled *best by our checks, not a prediction of views*.

## Limits (honest)

- These are craft rules, not guarantees. The script comparison picks the best of three by these checks; it cannot promise reach. A script can pass every check and still not land; only real results tell you.
- The checks read text. "Product shown by 5 s" looks for the product's name in the opening beats' words, not in the pictures. The vision check is what looks at the pictures.
- The look bible makes the prompts consistent. Whether a provider follows the prompt depends on the provider; the vision check catches the clear failures.
- Similarity checks against earlier and outside posts reduce copying. They do not guarantee copyright compliance.

## Sources

- vargHQ skills, MIT licence (see notice below):
  - [`video-script`](https://github.com/vargHQ/skills/tree/main/video-script): `SKILL.md`, `scripts/check_script.py`, `references/social.md`, `ad.md`, `judge.md`, `improve.md`
  - [`ai-ugc-ad-video`](https://github.com/vargHQ/skills/blob/main/ai-ugc-ad-video/SKILL.md)
  - [`product-video-hooks`](https://github.com/vargHQ/skills/tree/main/product-video-hooks)
  - [`varg-consistent-characters`](https://github.com/vargHQ/skills/tree/main/varg-consistent-characters)
  - [`varg-video-prompting`](https://github.com/vargHQ/skills/tree/main/varg-video-prompting)
- TikTok:
  - [Creative best practices for performance ads](https://ads.tiktok.com/help/article/creative-best-practices)
  - [Creative Codes](https://ads.tiktok.com/business/library/Creative_Codes_ENG.pdf)
  - [How TikTok recommends videos #ForYou](https://newsroom.tiktok.com/en-us/how-tiktok-recommends-videos-for-you)
- Google:
  - [About the ABCDs of effective video ads](https://support.google.com/google-ads/answer/14783551)
  - [ABCD reference guide](https://services.google.com/fh/files/misc/youtube_google_abcd_reference_guide_en.pdf)
- Instagram: Adam Mosseri on sends per reach as a ranking signal, [reported by Social Media Today](https://www.socialmediatoday.com/news/instagram-chief-post-share-rates-key-driver-reach/716540/). This is a secondary source.
- [Wikipedia: Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing)
- US FTC rule on fake reviews and testimonials (16 CFR 465), already enforced by the UGC honesty rules: [docs/UGC.md](UGC.md)

### vargHQ licence notice

Parts of `scriptCraft.ts`, `retention.ts` and `lookBible.ts` are adapted from vargHQ's skills: the checker logic, the phrase lists and the prompt structure.

```
MIT License

Copyright (c) 2026 vargai Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
