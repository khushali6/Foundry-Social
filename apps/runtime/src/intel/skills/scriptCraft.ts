import type { Beat, CreativeRequest, CritiqueIssue } from '@ovelle/shared';

/**
 * Script-writing skill: the craft rules Mira writes to, and a deterministic checker Ava's review cannot talk its way out of.
 *
 * Built from published guidance, not invented: the rules and the checker are adapted from vargHQ's MIT-licensed
 * `video-script` skill (scripts/check_script.py, references/social.md, ad.md, judge.md) and the sources it cites —
 * TikTok's creative best practices and Creative Codes, Google's ABCDs of effective video ads, the BBC subtitle guidelines
 * and Wikipedia's "Signs of AI writing". docs/SKILLS.md lists every source. The checker measures; it does not judge taste.
 */

/** Comfortable narration pace: 150 words a minute = 2.5 words a second (same as the studio's word budget). */
export const WPS = 2.5;
/** Reading on-screen text takes about 0.33 s a word (BBC subtitle guidelines: 160–180 wpm). */
export const CAPTION_S_PER_WORD = 0.33;
/** A beat longer than one generated clip has to be split into shots; 4–10 s clips follow the prompt best. */
export const MAX_SHOT_SEC = 10;

export type ScriptFormat = 'social' | 'ad' | 'demo';
const DEMO = new Set(['tutorial', 'product_demo', 'comparison']);
export function formatOf(req: CreativeRequest, archetype?: string | null): ScriptFormat {
  if (req.ugc || req.theme === 'promo') return 'ad';
  if (req.theme === 'candlestick' || req.theme === 'explainer' || req.theme === 'quick_tips') return 'demo';
  return archetype && DEMO.has(archetype) ? 'demo' : 'social';
}
/** When the hook must have landed: 3 s in feeds (TikTok, Reels, Shorts), 5 s for demos and longer YouTube videos. */
export function hookMaxSec(req: CreativeRequest, archetype?: string | null): number {
  if (req.platform === 'youtube' && (req.durationSec ?? 0) > 60) return 5;
  return formatOf(req, archetype) === 'demo' ? 5 : 3;
}

/** Phrases that mark machine-written copy (vargHQ list, from Wikipedia: Signs of AI writing). A reason to rewrite the line, not a ban on the idea. */
export const AI_TELLS = [
  'delve', 'tapestry', 'testament to', "in today's fast-paced", "in today's world", 'ever-evolving',
  'game-changer', 'game changer', 'revolutionize', 'revolutionise', 'unlock the power', 'unleash', 'elevate your',
  'seamless', 'seamlessly', 'cutting-edge', 'next level', 'look no further',
  "whether you're", 'imagine a world', 'buckle up', "let's dive in", 'dive into', 'without further ado',
  "it's not just", "isn't just", 'more than just', 'the best part?', "here's the thing", 'picture this',
  'say goodbye to', 'say hello to', 'transform the way', 'embark', 'journey', 'realm', 'landscape',
  'great question', 'excellent question', "you're absolutely right",
  "by the end you'll", 'by the end of this video', 'stay till the end', 'stay until the end', 'wait for it',
];
/** "It's not a glow. It's a vibe." — the contrast template a phrase list cannot catch. */
const NOT_X_ITS_Y = /\b(it's|it is|this is|that's|it was|this was|this isn't|it isn't|that isn't)\s+(not\s+)?(just\s+|only\s+)?(a |an |the )?[\w' -]{1,30}[.,;:\u2014\u2013-]+\s*(it's|it is|this is|that's|it was|this was)\b/;
export const WEAK_OPENERS = [
  'hey guys', 'hi guys', 'welcome back', 'in this video', "today we're going to", "today i'm going to",
  'have you ever wondered', 'did you know', 'hello everyone', "what's up", 'hi everyone', 'hey everyone',
];
export const CTA_WORDS = ['try', 'get', 'download', 'sign up', 'link', 'shop', 'order', 'start', 'join', 'follow',
  'comment', 'save', 'visit', 'book', 'grab', 'tap', 'watch', 'subscribe', 'install', 'claim', 'send', 'share', 'dm', 'buy'];
export const OUTROS = /\b(thanks for watching|that's (?:it|all) for (?:today|now)|see you (?:next time|soon|in the next)|don't forget to (?:like|subscribe|follow)|bye[- ]?bye|until next time)\b/i;

const norm = (s: string) => s.replace(/[’‘]/g, "'").toLowerCase();
/** Spoken words, without [stage directions] and (asides) and SPEAKER: labels. */
export function spokenWords(s: string): string[] {
  const t = s.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\b[A-Z][A-Z0-9 ]{1,20}:\s*/g, ' ');
  return t.match(/[A-Za-z0-9][A-Za-z0-9'’%$.,-]*/g) ?? [];
}
export function aiTells(text: string): string[] {
  const low = norm(text); const hits = AI_TELLS.filter((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`).test(low));
  if (NOT_X_ITS_Y.test(low)) hits.push("it's not X. it's Y");
  return hits;
}
export function weakOpener(text: string): string | null {
  const first = norm(text).trim().replace(/^["“'\s]+/, '');
  return WEAK_OPENERS.find((p) => first.startsWith(p)) ?? null;
}
/** Greetings that can be cut without changing what is said ("Welcome back, today we're flambé-ing… a tea?" → "Today we're…"). */
const GREETINGS = ['hey guys', 'hi guys', 'welcome back', 'hello everyone', "what's up", 'hi everyone', 'hey everyone', 'in this video'];
export function dropGreeting(text: string): string {
  const lead = /^[\s"“']*/.exec(text)![0]; const rest = text.slice(lead.length); const low = norm(rest);
  const g = GREETINGS.find((p) => low.startsWith(p) && !/[a-z0-9]/.test(low[p.length] ?? '')); if (!g) return text;
  const after = rest.slice(g.length).replace(/^(?:\s*(?:everyone|everybody|guys|friends|folks))?[\s,.!:;—–-]*/i, '');
  if (spokenWords(after).length < 3) return text; // nothing left worth saying: leave it for the writer
  return lead + after[0].toUpperCase() + after.slice(1);
}
export function sentences(text: string): string[] { return text.replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').split(/[.!?]+/).map((x) => x.trim()).filter(Boolean); }
export function hasCta(text: string, cta = ''): boolean {
  const low = norm(text); const c = norm(cta).split(/\s+/).filter((w) => w.length > 2).slice(0, 3);
  return (c.length > 0 && c.some((w) => low.includes(w))) || CTA_WORDS.some((w) => new RegExp(`\\b${w}\\b`).test(low));
}

/* ───────── prompt rules ───────── */

/** Hook-writing rules for Mira's 10 openings per concept. */
export function hookCraftRules(req: CreativeRequest): string {
  const sec = hookMaxSec(req); const max = Math.round(sec * WPS) + 1;
  return `HOOK CRAFT (from TikTok/Meta/Google creative guidance):
- Each opening names the topic or the viewer's problem in plain words — a viewer who stops reading after it knows what the video is about. Speakable in about ${sec} s: at most ${max} words is ideal.
- Vary the TYPE across the 10, not just the words: callout question to a specific viewer; payoff first (open on the result); problem and fix in one shot; a misconception to correct; a counted promise ("3 things…"); confession or "I was wrong"; warning ("Stop … until you see this"); a test ("Seeing if … actually …"); the hidden reason behind a familiar problem; the middle of the story; a reply to a real question from the audience.
- Match the viewer's awareness: unaware → open on the problem or a surprising moment; problem-aware → name the problem in their words; solution-aware → show why this one is different; product-aware → proof, a test or the offer.
- Never open with a warm-up: no "hey guys", "welcome back", "in this video", "did you know", "have you ever wondered".
- No machine phrasing: no "game-changer", "unlock", "elevate", "seamless", "say goodbye to", "picture this", "it's not just X, it's Y".
- Do not ask about or assert the viewer's personal attributes (health, body, finances, age) — "Do you have acne?" breaks Meta's personal-attributes rule.`;
}

/** Script-writing rules appended to Mira's scripting prompt. */
export function scriptCraftRules(req: CreativeRequest, archetype?: string | null): string {
  const d = req.durationSec ?? null; const fmt = formatOf(req, archetype); const hook = hookMaxSec(req, archetype);
  if (!d) return `SCRIPT CRAFT (stills/carousel):
- Slide 1 is the hook: it names the topic or the problem in at most 8 words and makes the payoff clear; it must work without any caption.
- One idea per slide, in an order where each slide gives a reason to swipe to the next ("but…", "so…", a numbered step). The last slide delivers the payoff and one action.
- Write the way people talk: short sentences, concrete nouns, numbers only from the evidence. No machine phrasing ("game-changer", "unlock", "elevate", "seamless", "it's not just X, it's Y").`;
  const rehook = d > 20 ? `\n- Re-hook: around ${Math.round(d * 0.4)}–${Math.round(d * 0.7)} s, turn the story ("but…", a new question, a reveal) so attention is earned again.` : '';
  return `SCRIPT CRAFT (from TikTok, Google ABCD and creator research; these are craft habits, not promises of reach):
- One viewer, one promise. Pick ONE structure that fits the concept: problem → agitate → solve; result first, then how; misconception first, then the truth; a question ladder (each answer raises the next question); or but/therefore (link beats with "but" and "so", never "and then").
- Beat 1 (0–${hook} s) is the hook: the picture, the spoken line and the on-screen text all say the SAME thing, and the on-screen text (≤ 8 words) works with the sound off. Name the topic in the first line.
- Right after the hook, hint that a payoff is coming, in this video's own words (never stock lines like "by the end you'll", "stay till the end" or "wait for it"), and give the first piece of value by about ${hook + 2} s.${fmt === 'ad' ? '\n- Show the product by 5 s and name it about two or three times in the video (Google ABCD: brand in the first five seconds).' : ''}
- Every beat must change something — what we know, what we see or what we feel. A beat you could cut without losing anything gets cut.
- Show, don't tell: the visual carries what the words don't need to say. Change the picture every 2–4 seconds; no beat longer than ${MAX_SHOT_SEC} s (one generated clip).
- Write for the ear: sentences under 15 words, contractions, words a person would actually say out loud. Each beat holds at most its seconds × ${WPS} spoken words; on-screen text needs about ${CAPTION_S_PER_WORD} s a word to read.
- Specific beats general: a concrete object, place, moment or number from the evidence beats an adjective.${rehook}
- End on the payoff, then ONE action${fmt === 'social' ? ' (or none)' : ''}. No "thanks for watching" or recap outro.
- No machine phrasing: no "game-changer", "unlock the power", "elevate your", "seamless", "dive into", "journey", "say goodbye to", "picture this", "it's not just X, it's Y".
- Describe every "visual" as real, filmable footage, in this order: shot size and subject first, then the ONE action, then the place and light. One action and at most one camera move per shot. Avoid what video models draw badly: reflections (mirrors, glass), tiny liquids or droplets on skin, readable text or charts, crowds, two locations in one shot, a result "appearing" on a face. Show the cause (hands, product, setting) and let the voice or on-screen text carry the outcome.
- Real, filmable means a specific place, one light source, ordinary props, real hands doing one thing. Avoid "cinematic", "stunning", "epic", "futuristic", "hyperrealistic", glowing or neon looks unless the brand asks for them.`;
}

/** Ava's observable checklist (adapted from vargHQ's judge protocol): count and quote, don't rate. */
export const CRITIC_CHECKLIST = `Before deciding, check these and QUOTE the beat for each problem you report:
- hook_miss (major): the first beat does not make clear what the video is about as a picture that works on mute.
- removable_beats (minor): beats you could cut without changing what happens or what the viewer learns.
- unsaid_lines (minor): spoken lines a person would not say out loud like that (stiff, written-sounding, ad-speak).
- unproducible_shots (major): shots an AI video model can't make in one clip of 10 s or less (crowds interacting, fine hand work on small parts, readable text inside the picture, fast sport, a shot that needs two locations).
- inventions (blocker): numbers, names, prices, offer conditions or results not in the evidence (a paraphrase of a listed fact is not an invention).
Decide in this order: inventions, hook misses, removable beats, unsaid lines, unproducible shots.`;

/* ───────── deterministic checker (port of check_script.py) ───────── */

/**
 * Measures a timed script: per-beat pace, hook timing and wording, caption read time, shot length, missing visuals,
 * machine phrasing, long sentences, "and then" chains and a clear ending. Overall length, overlaps, unsupported numbers
 * and claims are checked by the studio's own ruleCheck and are not repeated here.
 */
export function checkScript(s: { durationSec: number | null; beats: Beat[]; cta?: string }, req: CreativeRequest, archetype?: string | null): CritiqueIssue[] {
  const out: CritiqueIssue[] = []; const add = (severity: CritiqueIssue['severity'], area: string, detail: string, fix: string) => out.push({ severity, area, detail, fix, source: 'rule' });
  const beats = s.beats; if (!beats.length) return out;
  const timed = !!s.durationSec; const fmt = formatOf(req, archetype); const hookMax = hookMaxSec(req, archetype);
  if (timed) {
    beats.forEach((b, i) => {
      const d = Math.max(0.1, b.t1 - b.t0); const w = spokenWords(b.voiceover).length; const max = d * WPS;
      if (w > max * 1.15 && w - max >= 2) add('major', 'pace', `Beat ${i + 1}: ${w} spoken words in ${d.toFixed(1)}s (about ${Math.floor(max)} fit at a natural pace)`, 'Cut words from this beat or give it more time');
      else if (w > max) add('minor', 'pace', `Beat ${i + 1}: ${w} words in ${d.toFixed(1)}s is tight`, 'Trim a word or two');
      const sw = spokenWords(b.onScreen).length;
      if (sw && sw * CAPTION_S_PER_WORD > d + 0.05) add('minor', 'on-screen text', `Beat ${i + 1}: ${sw} on-screen words need ${(sw * CAPTION_S_PER_WORD).toFixed(1)}s to read; the beat is ${d.toFixed(1)}s`, 'Shorten the on-screen text');
      if (d > MAX_SHOT_SEC) add('minor', 'shots', `Beat ${i + 1} is ${d.toFixed(1)}s, longer than one generated clip (${MAX_SHOT_SEC}s)`, 'Split it into two shots with different pictures');
    });
    const h = beats[0];
    if (h.t0 > 0.01) add('major', 'hook', 'The first beat does not start at 0s', 'Start the hook on the first frame');
    if (h.t1 > hookMax) add('minor', 'hook', `The first beat ends at ${h.t1}s; the hook should land by ${hookMax}s`, 'Open with a shorter, sharper first beat');
  }
  beats.forEach((b, i) => { const v = b.visual.trim(); if (!v || v === '-' || v === '—') add('major', 'visual', `Beat ${i + 1} has no visual`, 'Say what we see in every beat'); });
  const h = beats[0];
  if (!h.voiceover.trim() && !h.onScreen.trim()) add('minor', 'hook', 'The first beat has no words on screen or spoken', 'Say what the video is about at once — on screen, so it works muted');
  const weak = weakOpener(h.voiceover || h.onScreen);
  if (weak) add('major', 'hook', `Opens with “${weak}” — a warm-up viewers scroll past`, 'Start on the subject, the conflict or the result');
  // Machine phrasing: one stray phrase is a note; in the hook, or twice or more, it makes the script read as generated.
  const tells: { beat: number; where: string; phrase: string }[] = [];
  beats.forEach((b, i) => { for (const [where, text] of [['spoken', b.voiceover], ['on screen', b.onScreen]] as const) for (const p of aiTells(text)) tells.push({ beat: i + 1, where, phrase: p }); });
  const heavy = tells.length >= 2 || tells.some((t) => t.beat === 1);
  for (const t of tells.slice(0, 4)) add(heavy ? 'major' : 'minor', 'voice', `Beat ${t.beat} (${t.where}): “${t.phrase}” reads as machine-written copy`, 'Say the concrete thing instead');
  const spoken = beats.map((b) => b.voiceover).join(' ');
  for (const sn of sentences(spoken).filter((x) => x.split(/\s+/).length > 20).slice(0, 2)) add('minor', 'voice', `A spoken sentence of ${sn.split(/\s+/).length} words: “${sn.slice(0, 60)}…”`, 'Split it in two for the ear');
  const andThen = (spoken.match(/\band then\b/gi) ?? []).length;
  if (andThen >= 2) add('minor', 'structure', `“and then” ×${andThen}: the beats are a list, not a story`, 'Link beats by cause — “but” or “so”');
  if (timed && fmt !== 'social') {
    const tail = beats.slice(-2).map((b) => `${b.voiceover} ${b.onScreen}`).join(' ');
    if (!hasCta(tail, s.cta)) add('minor', 'ending', 'No clear next step in the last two beats', 'End with one action: what to do and where');
  }
  if (timed) { const last = beats.at(-1)!; if (OUTROS.test(`${last.voiceover} ${last.onScreen}`)) add('minor', 'ending', 'Ends on an outro instead of the payoff', 'Cut the outro; end right after the payoff'); }
  return out;
}
