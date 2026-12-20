import { PLACEHOLDER_RX, videoTheme, type Beat, type CreativeRequest, type CritiqueIssue, type PolicyFinding, type VideoTheme } from '@ovelle/shared';
import { spokenWords } from './skills/scriptCraft.js';

/**
 * Prompt rules and deterministic checks for the video themes in packages/shared/src/themes.ts. Everything here is a no-op when
 * the request has no `theme`, so the normal studio flow is unchanged. Product videos in a UGC style use ugc.ts instead.
 *
 * The rule that runs through all of them: Ovelle writes every line. A theme gives the structure; the script must contain the
 * finished spoken lines, on-screen text and the closing punchline, never a template or a placeholder.
 */

export const themeOf = (req: CreativeRequest): VideoTheme | null => videoTheme(req.theme) ?? null;

const WRITE_EVERY_LINE = 'Write every line in full: each beat has its finished on-screen text and, unless the theme is silent, its finished spoken line; the last beat is a written punchline. No placeholders, no "[insert …]", no "TBD", no instructions to the owner.';

/** Replaces the "spread across archetypes" rule: every concept is the chosen theme, so variety comes from angle, example and opening line. */
export function themeIdeationRules(req: CreativeRequest): string {
  const t = themeOf(req); if (!t) return '';
  return [`- This is a "${t.label}" video (archetype "${t.archetype}"). Every concept uses this format: ${t.beats.join(' → ')}.`,
    '- Make the concepts differ in angle, example, setting and opening line, not in format.',
    ...t.care.map((c) => `- ${c}`)].join('\n');
}

export function themeScriptRules(req: CreativeRequest): string {
  const t = themeOf(req); if (!t) return '';
  return [`THEME: ${t.label.toUpperCase()}. ${t.blurb}`,
    `- Follow this beat structure: ${t.beats.map((b, i) => `${i + 1}. ${b}`).join(' ')}`,
    `- ${WRITE_EVERY_LINE}`,
    t.sound === 'silent' ? '- This is a silent video: every "voiceover" is an empty string. The words are the on-screen text.' : '- On-screen text (7 words or fewer per beat) repeats or sharpens the spoken line so the video works with the sound off.',
    ...t.craft.map((c) => `- ${c}`), ...t.care.map((c) => `- ${c}`),
    t.disclaimer ? `- The caption includes this line: "${t.disclaimer}"` : '',
    `- Look of the footage (for every "visual"): ${t.look}`,
    '- Each beat\'s "visual" describes ONE action and at most ONE camera move, as real, filmable footage. Put the subject and the action first.',
  ].filter(Boolean).join('\n');
}

export function themeCritiqueRules(req: CreativeRequest): string {
  const t = themeOf(req); if (!t) return '';
  return `This is a "${t.label}" video. Also flag as major: a beat of the theme's structure that is missing or out of order (${t.beats.map((b) => b.split(':')[0]).join(' / ')}); a line left as a placeholder or an instruction; ${t.care.join(' ')} Flag as minor: a closing punchline that is not memorable or does not follow from the lines before it.`;
}

/** Added to every image and video prompt of a themed project. */
export function themeMediaSuffix(req: CreativeRequest): string { return themeOf(req)?.look ?? ''; }

/** Phrases the candlestick theme must never contain: it teaches chart reading and gives no calls, predictions or income claims. */
const MARKET_CALLS = /\b(buy now|sell now|go long|go short|will (?:go|rise|fall|rally|crash|moon|pump|dump)|guaranteed|can'?t lose|easy money|risk[- ]?free|sure[- ]?thing|(?:\d+|\w+) ?% (?:win|success|accuracy)|win[- ]?rate|passive income|get rich|price target|(?:make|made|earn|earned) \$?\d[\d,]*(?:k|\b)|financial freedom|quit your (?:9|job))\b/i;

/** Deterministic theme checks, run with the normal script rules. */
export function themeRuleCheck(beats: Beat[], caption: string, req: CreativeRequest): CritiqueIssue[] {
  const t = themeOf(req); if (!t || !beats.length) return [];
  const out: CritiqueIssue[] = []; const add = (severity: CritiqueIssue['severity'], area: string, detail: string, fix: string) => out.push({ severity, area, detail, fix, source: 'rule' });
  // Every line is written: no placeholders, and the punchline (the last beat) has words.
  beats.forEach((b, i) => { const hit = `${b.voiceover} ${b.onScreen} ${b.visual}`.match(PLACEHOLDER_RX); if (hit) add('major', 'unfinished', `Beat ${i + 1} contains a placeholder (“${hit[0]}”)`, 'Write the finished line'); });
  if (`${caption}`.match(PLACEHOLDER_RX)) add('major', 'unfinished', 'The caption contains a placeholder', 'Write the finished caption');
  const last = beats.at(-1)!;
  if (!last.onScreen.trim() && !last.voiceover.trim()) add('major', 'punchline', 'The last beat has no words, so there is no punchline', 'End on a written punchline');
  if (beats.length < Math.min(3, t.beats.length)) add('major', 'structure', `Only ${beats.length} beat${beats.length === 1 ? '' : 's'} for a ${t.label} video, which needs about ${t.beats.length}`, `Follow the structure: ${t.beats.map((b) => b.split(':')[0]).join(' → ')}`);

  if (t.sound === 'silent') {
    const spoken = beats.filter((b) => spokenWords(b.voiceover).length > 0);
    if (spoken.length) add('major', 'silent', `Beat${spoken.length > 1 ? 's' : ''} ${spoken.map((b) => beats.indexOf(b) + 1).join(', ')} ${spoken.length > 1 ? 'have' : 'has'} a spoken line, but this video is silent`, 'Move the words to on-screen text and leave the voice-over empty');
    // Read time: at least 1 s plus 0.3 s a word, never under 1.5 s (read-along convention), so every line can be read.
    beats.forEach((b, i) => {
      const w = spokenWords(b.onScreen).length; const d = b.t1 - b.t0; if (!w || !(d > 0)) return;
      const need = Math.max(1.5, 1 + 0.3 * w);
      if (d + 0.05 < need) add('major', 'read time', `Beat ${i + 1}: ${w} word${w === 1 ? '' : 's'} need ${need.toFixed(1)}s to read; the beat is ${d.toFixed(1)}s`, 'Shorten the line or give the beat more time');
      if (w > 10) add('minor', 'read time', `Beat ${i + 1}: ${w} words on screen; keep each line to 10 or fewer`, 'Split or cut the line');
    });
    if (!beats.slice(0, -1).some((b) => !b.onScreen.trim()) && beats.length >= 4) add('minor', 'pacing', 'No quiet beat before the punchline', 'Hold one picture without new text just before the last line');
  }

  if (t.id === 'candlestick') {
    const all = `${beats.map((b) => `${b.voiceover} ${b.onScreen}`).join(' ')} ${caption}`;
    const m = all.match(MARKET_CALLS); if (m) add('blocker', 'financial claims', `A candlestick video must teach chart reading and make no calls, predictions or income claims (“${m[0]}”)`, 'Describe what the pattern looks like and its limits; remove the call or the promise');
    if (!/\b(not (?:financial|investment) advice|educational)\b/i.test(caption + ' ' + beats.at(-1)!.onScreen + ' ' + beats.at(-1)!.voiceover)) add('major', 'disclaimer', 'The educational, not-financial-advice line is missing', `Add “${t.disclaimer}” to the caption and the last beat`);
    if (!/\b(risk|fail|not always|no guarantee|context|limit)/i.test(all)) add('major', 'risk', 'The video never says patterns can fail or that trading carries risk', 'Add the limit of the pattern and the risk of loss');
  }
  if (t.id === 'whats_the_difference' && !/\bdifference\b|\bvs\.?\b|\bversus\b/i.test(`${beats[0].onScreen} ${beats[0].voiceover}`)) add('minor', 'hook', 'The first beat does not pose the “what’s the difference” question', 'Open by naming both things and asking the question');
  if (t.id === 'quick_tips') {
    const n = `${beats[0].onScreen} ${beats[0].voiceover}`.match(/\b(\d+|two|three|four|five)\b/i)?.[1]?.toLowerCase();
    const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 5 }; const promised = n ? (words[n] ?? Number(n)) : 0;
    if (promised && promised >= 2 && promised <= 5 && beats.length - 2 !== promised && beats.length - 1 !== promised) add('minor', 'structure', `The hook promises ${promised} tips but the script has ${beats.length} beats`, 'Match the number of tips to the promise');
  }
  return out;
}

/** Notes the owner sees at approval. */
export function themePolicy(req: CreativeRequest): PolicyFinding[] {
  const t = themeOf(req); if (!t) return [];
  const f: PolicyFinding[] = [];
  if (t.id === 'candlestick') f.push({ key: 'finance_education', severity: 'info', detail: 'Trading and markets content is policed by platforms and regulators. Videos must teach, not advise.', fix: 'Keep the educational disclaimer in the caption, make no returns or signals claims, and do not present the illustrated chart as real market data.' });
  return f;
}
