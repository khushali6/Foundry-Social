import type { Beat, ClaimFinding, PolicyFinding } from '@foundry/shared';
import { normKey, tokens } from './text.js';

/**
 * Claim checks. Health, money and comparison claims are found sentence by sentence; each one needs supporting evidence (the trigger
 * term itself must appear in a cited evidence item that also shares the claim's subject words) or it is a blocker — production is
 * refused until the claim is removed or evidence is added. Deliberately conservative: false positives cost an edit, false negatives
 * can cost the brand a regulator letter.
 */
const HEALTH = /\b(cures?|cured|heals?|healing|treats? (acne|eczema|psoriasis|rosacea|pain|anxiety|insomnia|disease|illness)|treatment for|prevents? (aging|ageing|wrinkles|acne|disease|illness|hair loss|cancer|colds?|flu)|diseases?|immune|immunity|detox(es|ify)?|weight loss|lose weight|burns? fat|fat[- ]burning|anti-?ag(e|ing)|reverses? (aging|ageing|damage)|clinically|dermatologist[- ]?(tested|approved|recommended)|doctor[- ]?(approved|recommended)|eczema|psoriasis|anxiety|depression|insomnia|pain relief|medical|therapeutic|boosts? (your )?(metabolism|immunity|immune system|testosterone)|hormones?|inflammation|clears? (acne|skin|breakouts)|scientifically proven|antioxidants?|nourish(es|ing)?|energy boost|boosts? (your )?energy|energi[sz](es|ing)|metabolism|gut health|hydrat(es|ing) (your )?(skin|body)|stress relief|relieves? stress)\b/i;
const MONEY = /\b(earn|earning|income|profits?|make money|get rich|passive income|returns? on|roi\b|double your|save up to|saves? you \$?\d|financial freedom|guaranteed (income|returns|savings)|\$\s?\d[\d,]*(\.\d+)?|\d[\d,]* ?(dollars|usd|eur|gbp)|[€£]\s?\d)/i;
const COMPARISON = /\b(better than|the best\b|best[- ](selling|rated|in class|on the market|in the world)|#1\b|number one|no\.? ?1\b|market[- ]leading|industry[- ]leading|beats?\b|outperforms?|cheaper than|faster than|stronger than|more (effective|powerful|natural) than|unlike (other|any|most)|the only\b|world'?s (best|first|leading)|superior to)/i;
const VERSUS = /\b(vs\.?|versus|compared (to|with))\b/i;

export function sentencesOf(text: string): string[] { return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 2); }

export function findClaims(i: { beats: Beat[]; caption: string; cta?: string }, evidence: string[], opts: { competitors?: string[]; ownNames?: string[] } = {}): ClaimFinding[] {
  const ev = evidence.map((e) => ({ text: normKey(e), tok: new Set(tokens(e)) }));
  const own = new Set(tokens((opts.ownNames ?? []).join(' ')));
  const comps = (opts.competitors ?? []).map((c) => c.toLowerCase()).filter((c) => c.length > 2);
  const texts = [...i.beats.flatMap((b) => [b.voiceover, b.onScreen]), i.caption, i.cta ?? ''].flatMap(sentencesOf);
  const out: ClaimFinding[] = []; const seen = new Set<string>();
  for (const s of texts) {
    const key = normKey(s); if (seen.has(key)) continue; seen.add(key);
    const cats: { category: ClaimFinding['category']; m: RegExpMatchArray }[] = [];
    const h = s.match(HEALTH); if (h) cats.push({ category: 'health', m: h });
    const m = s.match(MONEY); if (m) cats.push({ category: 'money', m });
    const c = s.match(COMPARISON) ?? (VERSUS.test(s) && comps.some((x) => s.toLowerCase().includes(x)) ? s.match(VERSUS) : null); if (c) cats.push({ category: 'comparison', m: c });
    for (const { category, m: hit } of cats) {
      const trigger = normKey(hit[0]); const subject = tokens(s).filter((t) => !own.has(t) && !normKey(hit[0]).split(' ').includes(t));
      // Support = an evidence item containing the trigger phrase AND sharing at least two (or half of the) subject words.
      const sup = ev.find((e) => e.text.includes(trigger) && subject.filter((t) => e.tok.has(t)).length >= Math.min(2, Math.ceil(subject.length / 2)));
      out.push({ category, sentence: s.slice(0, 300), supported: !!sup, support: sup ? sup.text.slice(0, 200) : null, severity: 'blocker' });
    }
  }
  // Numbers and statistics ("93% of users", "3x faster", "10,000 customers") need the same number in the evidence. When evidence
  // about the same subject gives a different number, the sentence contradicts what we know and blocks approval.
  for (const s of texts) {
    if (out.some((o) => o.sentence === s.slice(0, 300))) continue;
    const nums = [...s.matchAll(STAT)].map((m) => m[1].replace(/,/g, '')); if (!nums.length) continue;
    const subject = tokens(s).filter((t) => !own.has(t) && !/^\d/.test(t));
    const related = ev.filter((e) => subject.filter((t) => e.tok.has(t)).length >= Math.min(2, Math.max(1, Math.ceil(subject.length / 3))));
    const same = related.find((e) => nums.every((n) => e.text.replace(/,/g, '').includes(n)));
    if (same) { out.push({ category: 'stat', sentence: s.slice(0, 300), supported: true, support: same.text.slice(0, 200), severity: 'major' }); continue; }
    const other = related.find((e) => /\d/.test(e.text));
    if (other) out.push({ category: 'contradiction', sentence: s.slice(0, 300), supported: false, support: other.text.slice(0, 200), severity: 'blocker' });
    else out.push({ category: 'stat', sentence: s.slice(0, 300), supported: false, support: null, severity: 'blocker' });
  }
  return out;
}
const STAT = /(\d[\d,]*(?:\.\d+)?)\s?(?:%|percent\b|x\b|times (?:more|faster|better|longer|stronger)|\+?\s*(?:customers|users|people|reviews|buyers|clients|sold|orders|five-star|5-star))/gi;

/** Platform policy and rights checks for a finished plan or script, plus the AI-content disclosure to use when posting. */
export function policyCheck(i: { platform: string; caption: string; beats: Beat[]; hashtags: string[]; brief: string; archetype?: string | null; category?: string | null;
  generated: { kind: 'image' | 'video' | 'audio' }[]; music: { title: string; rightsConfirmed: boolean } | null; brandAssets: { title: string; rightsConfirmed: boolean }[] }): { findings: PolicyFinding[]; aiDisclosure: string | null } {
  const text = `${i.caption}\n${i.beats.map((b) => `${b.voiceover} ${b.onScreen}`).join('\n')}`; const low = text.toLowerCase(); const f: PolicyFinding[] = [];
  const kinds = new Set(i.generated.map((g) => g.kind));
  let aiDisclosure: string | null = null;
  if (kinds.size) {
    const what = [kinds.has('video') && 'video', kinds.has('image') && 'imagery', kinds.has('audio') && 'voice-over'].filter(Boolean).join(' and ');
    aiDisclosure = `Made with AI-generated ${what}.`;
    const label: Record<string, string> = { tiktok: 'TikTok’s “AI-generated content” label', youtube: 'YouTube’s “altered or synthetic content” disclosure', instagram: 'Instagram’s “AI info” label', linkedin: 'a clear note in the caption (LinkedIn shows content credentials when present)' };
    f.push({ key: 'ai_label', severity: kinds.has('video') || kinds.has('audio') ? 'major' : 'info', detail: `This post uses AI-generated ${what}. Platforms ask creators to label realistic synthetic media; rules change, so check the current policy.`, fix: `Turn on ${label[i.platform] ?? 'the platform’s AI label'} when posting${kinds.has('audio') ? ' and do not present the synthetic voice as a real person' : ''}.` });
  }
  if (i.music && !i.music.rightsConfirmed) f.push({ key: 'music_rights', severity: 'blocker', detail: `Music “${i.music.title}” has no rights confirmation.`, fix: 'Confirm you own or licensed the track for commercial social use (Brand assets → rights), or remove the music.' });
  for (const a of i.brandAssets.filter((x) => !x.rightsConfirmed)) f.push({ key: `asset_rights_${normKey(a.title).slice(0, 30)}`, severity: 'major', detail: `Brand asset “${a.title}” is used without a rights confirmation.`, fix: 'Confirm the brand owns it (and has releases for any people shown), or let the studio generate that slot.' });
  if (/\b(like if|tag (\d+|one|two|three|a|your) friends?|share (this )?if|comment (yes|below|“?yes”?) if|follow for follow|like for like)\b/.test(low)) f.push({ key: 'engagement_bait', severity: 'major', detail: 'Contains engagement bait (asking for likes, tags or shares as a mechanic).', fix: 'Platforms demote engagement bait. Ask a genuine question instead.' });
  if (/\b(giveaway|win a\b|contest|sweepstakes?|raffle)\b/.test(low)) f.push({ key: 'giveaway', severity: 'major', detail: 'Mentions a giveaway or contest.', fix: `Publish official rules (eligibility, dates, how winners are chosen)${i.platform === 'instagram' ? ' and state that Instagram is not involved' : ''}; check local promotion law.` });
  if (/\b(partnered with|in partnership with|gifted|sponsored by|paid partnership|thanks to @)\b/.test(low) && !/(#ad\b|#sponsored|paid partnership)/.test(low)) f.push({ key: 'disclosure', severity: 'major', detail: 'Mentions a partnership without a disclosure.', fix: 'Add #ad / use the platform’s paid-partnership label.' });
  if (/\b(are you|you'?re|for) (overweight|fat|depressed|anxious|diabetic|in debt|broke|single|struggling with (acne|weight|debt))\b/.test(low)) f.push({ key: 'personal_attributes', severity: 'major', detail: 'Asserts a personal attribute of the viewer (health, finances, relationship status).', fix: 'Meta’s ad policies forbid implying you know these about the viewer. Speak about the situation, not the person.' });
  if ((i.archetype === 'transformation' || /before (and|&|\/) after/.test(low)) && /(skin|beauty|health|fitness|weight|diet|supplement)/i.test(`${i.category ?? ''} ${i.brief}`)) f.push({ key: 'before_after', severity: 'major', detail: 'Before/after framing for a health or beauty result.', fix: 'Show it only with evidence and realistic, typical results; many ad platforms restrict before/after imagery.' });
  return { findings: f, aiDisclosure };
}
