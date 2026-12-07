import type { HistoryStat, PerformanceHistory, VoiceProfile } from '@foundry/shared';
import type { DB } from '../db/database.js';
import { safeJson } from '../util/ids.js';
import { hookOf, median, normKey, tokens } from './text.js';

export const HOOK_STYLES = ['question', 'number', 'how_to', 'pov', 'myth', 'story', 'direct', 'statement'] as const;
export type HookStyle = (typeof HOOK_STYLES)[number];
/** Rule-based style of an opening line. Transparent and stable, so the same hook is always classified the same way. */
export function hookStyle(text: string): HookStyle {
  const t = text.trim().toLowerCase().replace(/^["“'‘]+/, '');
  if (/^(how to|here'?s how|\d+ (steps?|ways?|tips?))\b/.test(t)) return 'how_to';
  if (/^(pov\b|when you\b|that feeling|me when\b)/.test(t)) return 'pov';
  if (/\b(myth|stop (doing|using)|you'?re doing it wrong|truth about|nobody tells you|actually)\b/.test(t)) return 'myth';
  if (/\?\s*$/.test(t) || /^(why|what|do you|did you|have you|ever|is it|are you|can you|would you)\b/.test(t)) return 'question';
  if (/^\d|\b\d+(\.\d+)?\s?(%|x|seconds?|minutes?|days?|steps?|things?|reasons?)\b/.test(t)) return 'number';
  if (/^(i|we|my|our|last (week|year|month)|yesterday|when i|when we)\b/.test(t)) return 'story';
  if (/^(you|your)\b/.test(t)) return 'direct';
  return 'statement';
}
const EMOJI = /\p{Extended_Pictographic}/gu;

interface Row { id: string; caption: string; kind: string; platform: string; index: number | null; archetype: string | null }

/**
 * The brand's own history, from posts on its connected accounts: which hook styles, studio archetypes and formats did better than
 * the account's own baseline (engagement index = item rate ÷ median rate of the same account). Observational, never causal, and
 * stated with sample sizes; a style needs at least 3 posts before it influences any score.
 */
export class HistoryService {
  constructor(private db: DB) {}
  private rows(brandId: string): Row[] {
    return (this.db.prepare(`SELECT c.id, c.caption, c.kind, c.platform, c.normalized, cc.archetype FROM content_items c
      LEFT JOIN content_drafts d ON d.id=c.draft_id LEFT JOIN creative_projects p ON p.id=d.studio_project_id LEFT JOIN creative_concepts cc ON cc.id=p.selected_concept_id
      WHERE c.brand_id=? AND c.caption IS NOT NULL AND c.caption!=''`).all(brandId) as Record<string, any>[])
      .map((r) => { const n = safeJson<{ engagementIndex?: number | null }>(r.normalized, {}); return { id: r.id, caption: r.caption, kind: r.kind, platform: r.platform, index: typeof n.engagementIndex === 'number' ? n.engagementIndex : null, archetype: r.archetype ?? null }; });
  }
  history(brandId: string): PerformanceHistory {
    const rows = this.rows(brandId).filter((r) => r.index !== null);
    const by = (k: (r: Row) => string | null): HistoryStat[] => {
      const g = new Map<string, number[]>(); for (const r of rows) { const key = k(r); if (key) g.set(key, [...(g.get(key) ?? []), r.index!]); }
      return [...g.entries()].map(([key, v]) => ({ key, n: v.length, medianIndex: +median(v).toFixed(2) })).sort((a, b) => b.medianIndex - a.medianIndex);
    };
    return { posts: rows.length, hookStyles: by((r) => hookStyle(hookOf(r.caption))), archetypes: by((r) => r.archetype), formats: by((r) => `${r.kind} · ${r.platform}`),
      note: 'Engagement index = a post’s engagement rate ÷ the median rate of the same account. Styles need ≥3 posts before they affect scores. Observational, not causal.' };
  }
  /** Score line for a concept from the brand's own history (neutral 0.5 when there is not enough data). */
  scoreLine(h: PerformanceHistory, archetype: string, hook: string): { value: number; why: string } {
    const parts: { v: number; why: string }[] = [];
    const a = h.archetypes.find((x) => x.key === archetype && x.n >= 3); if (a) parts.push({ v: 0.5 + (a.medianIndex - 1) * 0.5, why: `your ${archetype.replace(/_/g, ' ')} posts ran ${a.medianIndex}× baseline (n=${a.n})` });
    const style = hookStyle(hook); const s = h.hookStyles.find((x) => x.key === style && x.n >= 3); if (s) parts.push({ v: 0.5 + (s.medianIndex - 1) * 0.5, why: `${style.replace('_', ' ')} openings ran ${s.medianIndex}× baseline (n=${s.n})` });
    if (!parts.length) return { value: 0.5, why: h.posts ? `No style with ≥3 of your posts matches (${h.posts} posts with metrics)` : 'No published posts with metrics yet — neutral' };
    const v = parts.reduce((x, p) => x + p.v, 0) / parts.length; return { value: Math.max(0, Math.min(1, v)), why: `On your own accounts, ${parts.map((p) => p.why).join('; ')}` };
  }
  /** Prompt section summarising what worked on the brand's own accounts. */
  promptBlock(h: PerformanceHistory): string {
    const good = [...h.hookStyles, ...h.archetypes].filter((x) => x.n >= 3 && x.medianIndex >= 1.15).slice(0, 4);
    const weak = [...h.hookStyles, ...h.archetypes].filter((x) => x.n >= 3 && x.medianIndex <= 0.85).slice(0, 3);
    if (!good.length && !weak.length) return '';
    return ['WHAT WORKED ON THIS BRAND’S OWN ACCOUNTS (observed, not a guarantee):', ...good.map((x) => `- ${x.key.replace(/_/g, ' ')}: ${x.medianIndex}× the account baseline (n=${x.n})`), ...weak.map((x) => `- ${x.key.replace(/_/g, ' ')} underperformed: ${x.medianIndex}× (n=${x.n})`)].join('\n');
  }

  /** Brand voice measured from the brand's own captions (never competitors'). Needs at least 5 posts. */
  voice(brandId: string, brandName = ''): VoiceProfile {
    const rows = this.rows(brandId).filter((r) => r.caption.trim().length >= 12);
    const empty: VoiceProfile = { posts: rows.length, basis: 'own posts', avgWords: 0, avgSentenceWords: 0, emojiPerPost: 0, hashtagsPerPost: 0, questionRate: 0, exclamationRate: 0, person: 'mixed', casing: 'mixed', openers: [], phrases: [], examples: [],
      summary: rows.length ? `Only ${rows.length} post${rows.length === 1 ? '' : 's'} with captions — at least 5 are needed to learn the voice, so the tone written in the brand profile is used.` : 'No posts from connected accounts yet — the tone written in the brand profile is used.' };
    if (rows.length < 5) return empty;
    const body = (c: string) => c.replace(/#[\p{L}\p{N}_]+/gu, '').trim();
    const words = rows.map((r) => (body(r.caption).match(/\S+/g) ?? []).length);
    const sents = rows.flatMap((r) => body(r.caption).split(/(?<=[.!?])\s+|\n+/).map((s) => (s.match(/\S+/g) ?? []).length).filter((n) => n > 0));
    const count = (re: RegExp) => rows.reduce((a, r) => a + (r.caption.match(re) ?? []).length, 0);
    const we = count(/\b(we|our|us)\b/gi), i = count(/\b(i|my|me)\b/g), you = count(/\b(you|your)\b/gi); const tot = we + i + you || 1;
    const person: VoiceProfile['person'] = we / tot > 0.5 ? 'we' : i / tot > 0.5 ? 'i' : you / tot > 0.5 ? 'you' : 'mixed';
    const firsts = rows.map((r) => body(r.caption).trim()).filter(Boolean);
    const lower = firsts.filter((f) => /^[a-z]/.test(f) && !/[A-Z]{2}/.test(f.slice(0, 40))).length / firsts.length; const title = firsts.filter((f) => (f.split(' ').slice(0, 4).every((w) => /^[A-Z]/.test(w)))).length / firsts.length;
    const casing: VoiceProfile['casing'] = lower > 0.6 ? 'lower' : title > 0.5 ? 'title' : lower < 0.2 ? 'sentence' : 'mixed';
    const op = new Map<string, number>(); for (const f of firsts) { const k = normKey(f).split(' ').slice(0, 2).join(' '); if (k.split(' ').length === 2) op.set(k, (op.get(k) ?? 0) + 1); }
    const own = new Set(tokens(brandName)); const bi = new Map<string, Set<string>>();
    for (const r of rows) { const t = tokens(body(r.caption)).filter((x) => !own.has(x)); for (let k = 0; k < t.length - 1; k++) { const g = `${t[k]} ${t[k + 1]}`; bi.set(g, (bi.get(g) ?? new Set()).add(r.id)); } }
    const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    const v: VoiceProfile = {
      posts: rows.length, basis: 'own posts', avgWords: Math.round(avg(words)), avgSentenceWords: +avg(sents).toFixed(1), emojiPerPost: +(count(EMOJI) / rows.length).toFixed(1),
      hashtagsPerPost: +(count(/#[\p{L}\p{N}_]+/gu) / rows.length).toFixed(1), questionRate: +(rows.filter((r) => /\?/.test(r.caption)).length / rows.length).toFixed(2), exclamationRate: +(rows.filter((r) => /!/.test(r.caption)).length / rows.length).toFixed(2),
      person, casing, openers: [...op.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k),
      phrases: [...bi.entries()].filter(([, s]) => s.size >= 3).sort((a, b) => b[1].size - a[1].size).slice(0, 6).map(([k]) => k),
      examples: [...rows].sort((a, b) => (b.index ?? -1) - (a.index ?? -1)).slice(0, 3).map((r) => ({ text: r.caption.slice(0, 280), index: r.index })), summary: '',
    };
    v.summary = [`Measured from ${v.posts} of the brand’s own posts:`, `about ${v.avgWords} words per caption, sentences of ~${v.avgSentenceWords} words`, `${v.person === 'mixed' ? 'mixed person' : `speaks as “${v.person}”`}`, `${v.casing} case`,
      `${v.emojiPerPost} emoji and ${v.hashtagsPerPost} hashtags per post`, v.questionRate >= 0.3 ? 'often asks questions' : null, v.exclamationRate >= 0.4 ? 'uses exclamation marks often' : v.exclamationRate < 0.1 ? 'rarely uses exclamation marks' : null].filter(Boolean).join(', ').replace(':,', ':') + '.';
    return v;
  }
  /** Deterministic voice fit of a line against the measured profile (0..1, 0.6 when there is no profile). */
  voiceFit(v: VoiceProfile, line: string): { value: number; why: string } {
    if (v.posts < 5 || !v.avgSentenceWords) return { value: 0.6, why: 'No measured voice yet' };
    const n = (line.match(/\S+/g) ?? []).length; const lenOff = Math.abs(n - v.avgSentenceWords) / Math.max(4, v.avgSentenceWords);
    const emoji = (line.match(EMOJI) ?? []).length; const emojiOff = v.emojiPerPost < 0.3 && emoji > 0 ? 0.3 : 0;
    const caseOff = v.casing === 'lower' && /^[A-Z]/.test(line) ? 0.1 : v.casing === 'sentence' && /^[a-z]/.test(line) ? 0.1 : 0;
    const value = Math.max(0, Math.min(1, 1 - lenOff * 0.5 - emojiOff - caseOff));
    return { value, why: `${n} words vs ~${v.avgSentenceWords} typical${emojiOff ? '; uses emoji the brand rarely uses' : ''}${caseOff ? `; casing differs from the brand’s ${v.casing} case` : ''}` };
  }
}
