import type { Beat, CreativeRequest, RetentionReview, ReviewCheck } from '@ovelle/shared';
import { CTA_WORDS, MAX_SHOT_SEC, OUTROS, WPS, aiTells, formatOf, hasCta, hookMaxSec, sentences, spokenWords, weakOpener } from './scriptCraft.js';

/**
 * Attention checklist ("will people keep watching?"): observable, yes/no checks on the script, each traceable to published
 * platform guidance or creator research. It is computed from the script on every read, so it always matches what the owner
 * sees. It is NOT a virality score: no checklist can predict views, reach or sales, and the note says so.
 */
export const REVIEW_NOTE = 'A checklist of habits that help people keep watching, from TikTok, Google and creator guidance. It is not a prediction of views, reach or sales — only real results can tell you that.';

const STOP = new Set(['the', 'and', 'for', 'with', 'your', 'you', 'our', 'this', 'that', 'are', 'was', 'from', 'about', 'how', 'why', 'what', 'into', 'out', 'its', 'it\'s', 'all', 'can', 'but', 'not', 'get', 'more', 'make', 'video', 'post', 'reel', 'short', 'shorts', 'tiktok', 'instagram', 'youtube', 'linkedin', 'show', 'want', 'brand', 'people', 'just', 'like', 'one', 'two', 'three', 'new', 'now', 'day', 'way', 'thing', 'things']);
const toks = (s: string) => (s.toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]{3,}/g) ?? []).filter((w) => !STOP.has(w));
const stem = (w: string) => w.replace(/(ing|ers|er|es|s|ed)$/, '');
const TURN = /\b(but|except|instead|turns out|here's (?:the|why|what)|the catch|wait|so why|until)\b|\?/i;

export function retentionReview(s: { durationSec: number | null; beats: Beat[]; caption: string; cta?: string }, req: CreativeRequest, concept?: { title?: string; angle?: string; archetype?: string | null } | null): RetentionReview {
  const checks: ReviewCheck[] = [];
  const add = (key: string, label: string, ok: boolean | null, why: string, fix: string, source: string) => checks.push({ key, label, status: ok === null ? 'na' : ok ? 'pass' : 'fail', why, fix: ok ? null : fix, source });
  const beats = s.beats; const d = s.durationSec; const archetype = concept?.archetype ?? null; const fmt = formatOf(req, archetype);
  if (!beats.length) return { passed: 0, total: 0, checks, note: REVIEW_NOTE };
  const first = beats[0]; const firstText = `${first.voiceover} ${first.onScreen}`.trim();
  const hookMax = hookMaxSec(req, archetype);

  if (d) add('hook_time', `Hook lands by ${hookMax}s`, first.t1 <= hookMax, `The first beat runs 0–${first.t1}s.`, `Cut the first beat to ${hookMax}s or less.`, 'TikTok creative best practices; Google ABCD (Attention)');
  const osw = spokenWords(first.onScreen).length;
  add('muted', 'Works with the sound off', osw > 0 && osw <= 8, osw ? `The opening text has ${osw} word(s).` : 'The opening has no on-screen text.', 'Put the hook on screen in 8 words or fewer, so it reads muted.', 'Google ABCD: title cards that work with the sound off');
  const topic = new Set([...toks(`${req.brief} ${(req.products ?? []).join(' ')} ${concept?.title ?? ''} ${concept?.angle ?? ''} ${req.ugc?.productName ?? ''}`)].map(stem));
  const named = toks(firstText).filter((w) => topic.has(stem(w)));
  add('topic', 'Says what it is about in the first line', named.length > 0, named.length ? `The opening mentions “${[...new Set(named)].slice(0, 3).join('”, “')}”.` : 'No word in the opening points to the topic of the brief.', 'Name the topic or the viewer\'s problem in the first line.', 'vargHQ video-script test round: hooks that hid the topic lost');
  const weak = weakOpener(first.voiceover || first.onScreen);
  add('no_warmup', 'Starts without a warm-up', !weak, weak ? `Opens with “${weak}”.` : 'Opens on the subject.', 'Start on the subject, the conflict or the result.', 'vargHQ video-script checker (weak openers)');
  if (fmt === 'ad' || fmt === 'demo') {
    const product = toks(`${req.ugc?.productName ?? ''} ${(req.products ?? []).join(' ')}`).map(stem);
    const early = beats.filter((b) => b.t0 < 5 || !d).slice(0, d ? undefined : 2).map((b) => `${b.visual} ${b.voiceover} ${b.onScreen}`).join(' ');
    const seen = product.length ? toks(early).map(stem).some((w) => product.includes(w)) : /\bproduct\b/i.test(early);
    add('product_early', d ? 'Product shown by 5s' : 'Product shown on the first slides', seen, seen ? 'The product appears in the opening.' : 'The product is not in the opening beats.', 'Show (and say) the product in the first five seconds.', 'Google ABCD (Branding): brand in the first five seconds');
  }
  if (d) {
    const words = spokenWords(beats.map((b) => b.voiceover).join(' ')).length; const budget = Math.floor(d * WPS);
    const tight = beats.some((b) => spokenWords(b.voiceover).length > Math.max(0.1, b.t1 - b.t0) * WPS * 1.15 + 1);
    add('pace', 'Speakable at a natural pace', words <= budget * 1.05 && !tight, `${words} spoken words for ${d}s (about ${budget} fit at 150 words a minute)${tight ? '; at least one beat is crammed' : ''}.`, 'Cut words until every beat can be said without rushing.', 'vargHQ video-script: fit the clock (150 wpm)');
    const lens = beats.map((b) => b.t1 - b.t0); const avg = lens.reduce((a, x) => a + x, 0) / lens.length; const longest = Math.max(...lens);
    add('cuts', 'A new picture every few seconds', avg <= 5 && longest <= MAX_SHOT_SEC, `Beats average ${avg.toFixed(1)}s; the longest is ${longest.toFixed(1)}s.`, 'Split long beats so the picture changes every 2–4 seconds.', 'Google ABCD: more than two shots in the first five seconds; vargHQ shot length');
    if (d > 20) {
      const mid = beats.filter((b) => b.t0 >= d * 0.3 && b.t0 <= d * 0.75);
      const turn = mid.find((b) => TURN.test(`${b.voiceover} ${b.onScreen}`));
      add('rehook', 'Re-hooks in the middle', !!turn, turn ? `Beat at ${turn.t0}s turns the story (“${(turn.voiceover || turn.onScreen).slice(0, 50)}”).` : `Nothing between ${Math.round(d * 0.3)}s and ${Math.round(d * 0.75)}s turns the story.`, 'Add a turn in the middle: “but…”, a new question or a reveal.', 'vargHQ social reference: re-hook at 20–25 s in longer shorts');
    } else add('rehook', 'Re-hooks in the middle', null, 'Not needed under 20 seconds.', '', 'vargHQ social reference');
    const last = beats.at(-1)!;
    add('ending', 'Ends on the payoff', !OUTROS.test(`${last.voiceover} ${last.onScreen}`) && !!(last.voiceover.trim() || last.onScreen.trim() || last.visual.trim()), OUTROS.test(`${last.voiceover} ${last.onScreen}`) ? 'The last beat is an outro.' : 'The last beat carries content, not an outro.', 'End right after the payoff; drop the outro.', 'vargHQ social reference (Hoyos: cutting the tail raised retention)');
  }
  const tail = beats.slice(-2).map((b) => `${b.voiceover} ${b.onScreen}`).join(' ').toLowerCase();
  const verbs = new Set(CTA_WORDS.filter((w) => new RegExp(`\\b${w}\\b`).test(tail)));
  const wantCta = fmt !== 'social' || !!s.cta?.trim();
  if (wantCta) add('one_action', 'One clear action at the end', hasCta(tail, s.cta) && verbs.size <= 2, verbs.size > 2 ? `The ending asks for ${verbs.size} different things (${[...verbs].join(', ')}).` : hasCta(tail, s.cta) ? 'The ending asks for one thing.' : 'The ending does not say what to do next.', 'Ask for exactly one thing at the end.', 'vargHQ ad reference: one action');
  const spoken = beats.map((b) => b.voiceover).join(' ');
  const tells = beats.flatMap((b) => [...aiTells(b.voiceover), ...aiTells(b.onScreen)]); const longS = sentences(spoken).filter((x) => x.split(/\s+/).length > 20).length;
  add('human_voice', 'Sounds like a person, not a template', tells.length === 0 && longS === 0, tells.length ? `Machine phrasing: “${[...new Set(tells)].slice(0, 3).join('”, “')}”.` : longS ? `${longS} spoken sentence(s) over 20 words.` : 'No template phrases or run-on sentences.', 'Rewrite those lines the way you would say them to a friend.', 'Wikipedia: Signs of AI writing (via vargHQ checker)');
  const all = `${spoken} ${beats.map((b) => b.onScreen).join(' ')} ${s.caption} ${s.cta ?? ''}`;
  const reason = /\?/.test(all) ? 'asks the viewer a question (a reason to comment)' : /\b(save|send|share|tag|bookmark)\b/i.test(all) ? 'gives a reason to save or send it' : /\b(\d+|first|second|third|step)\b/i.test(spoken) && ['tutorial', 'myth_bust', 'comparison', 'quiz_poll'].includes(archetype ?? '') ? 'is a list or how-to people keep' : null;
  add('share_reason', 'Gives a reason to save, send or comment', !!reason, reason ? `It ${reason}.` : 'Nothing invites a save, a send or a reply.', 'Add one: a genuine question, a step-by-step worth saving, or a line worth sending to a friend.', 'TikTok and Instagram list shares, comments and sends among their ranking signals');
  const applicable = checks.filter((c) => c.status !== 'na');
  return { passed: applicable.filter((c) => c.status === 'pass').length, total: applicable.length, checks, note: REVIEW_NOTE };
}
