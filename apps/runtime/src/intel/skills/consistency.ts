/**
 * Does the script stay true to the brief and the brand's own facts? Three checks from the second live video, none of which the
 * critic caught: the caption said "low-sugar" for a zero-sugar drink, a brief about the afternoon became a sunset/evening piece,
 * and a cold sparkling tea was shown steaming in a teacup. Each finding is a major issue, so the critique loop rewrites the script.
 * Product names are taken out first: "Yuzu Morning" is a flavour, not a time of day.
 */
import type { Beat, BrandDto, CreativeRequest } from '@ovelle/shared';
import type { CritiqueIssue } from '@ovelle/shared';

const norm = (s: string) => ` ${s.toLowerCase().replace(/[‐-―-]/g, ' ').replace(/[^a-z0-9%]+/g, ' ').replace(/\s+/g, ' ').trim()} `;

/** Product attributes that are claims: each group's variants are different claims, not synonyms ("low sugar" is not "zero sugar"). */
const ATTRIBUTES: { topic: string; variants: { label: string; re: RegExp }[] }[] = [
  { topic: 'sugar', variants: [
    { label: 'zero sugar', re: / (zero sugar|sugar free|no sugar|0 ?g sugar|no added sugar|unsweetened|without sugar) / },
    { label: 'low sugar', re: / (low sugar|less sugar|lightly sweetened|reduced sugar|barely sweet|a little sugar|low in sugar) / },
  ] },
  { topic: 'calories', variants: [
    { label: 'zero calories', re: / (zero calories?|zero cal|no calories|calorie free|0 calories?) / },
    { label: 'low calories', re: / (low calories?|low cal|light on calories|few calories|under \d+ calories) / },
  ] },
  { topic: 'caffeine', variants: [
    { label: 'caffeine free', re: / (caffeine free|no caffeine|zero caffeine|decaf|without caffeine) / },
    { label: 'low caffeine', re: / (low caffeine|gentle caffeine|light caffeine|a little caffeine) / },
    { label: 'caffeinated', re: / (caffeinated|caffeine boost|energy boost|with caffeine|natural caffeine) / },
  ] },
  { topic: 'alcohol', variants: [
    { label: 'alcohol free', re: / (alcohol free|non alcoholic|zero alcohol|0 0%|no alcohol) / },
    { label: 'alcoholic', re: / (cocktail|spiked|boozy|abv|alcoholic) / },
  ] },
  { topic: 'diet', variants: [{ label: 'vegan', re: / vegan / }] },
  { topic: 'diet', variants: [{ label: 'gluten free', re: / gluten free / }] },
  { topic: 'diet', variants: [{ label: 'organic', re: / organic / }] },
];

const PERIODS: { id: string; label: string; re: RegExp }[] = [
  { id: 'morning', label: 'morning', re: / (morning|mornings|sunrise|dawn|breakfast|wake up|alarm clock|first coffee|commute in) / },
  { id: 'afternoon', label: 'afternoon', re: / (afternoon|afternoons|midday|noon|lunch|lunchtime|lunch break|3 ?pm|2 ?pm|4 ?pm|slump|mid afternoon) / },
  { id: 'evening', label: 'evening', re: / (evening|evenings|sunset|sunsets|dusk|dinner|after work|golden hour|sun sets|sundown) / },
  { id: 'night', label: 'night', re: / (night|nights|nighttime|bedtime|midnight|moonlight|late night|before bed) / },
];
const countOf = (text: string, re: RegExp) => (text.match(new RegExp(re.source, 'g')) ?? []).length;

/** Signs the product is served cold, and signs a script shows it hot. "warm" alone is tone ("warm light"), so only warm drinks count. */
const COLD = / (cold brew|cold brewed|iced|ice cold|chilled|sparkling|fizzy|carbonated|soda|seltzer|served cold|over ice) /;
const HOT = / (steam|steaming|steamy|hot tea|hot cup|piping hot|kettle|teacup|tea cup|teapot|mug of|warm cup|warm drink|warm tea|simmer|boiling|brewing pot) /;

export function consistencyCheck(s: { beats: Beat[]; caption: string; hashtags?: string[]; cta?: string }, req: CreativeRequest, brand: BrandDto, evidence: string[]): CritiqueIssue[] {
  const out: CritiqueIssue[] = [];
  const names = [brand.name, ...brand.products, ...(req.products ?? [])].filter((x) => x && x.trim().length > 1).map((x) => norm(x).trim()).sort((a, b) => b.length - a.length);
  const strip = (t: string) => names.reduce((acc, n) => acc.split(` ${n} `).join(' '), norm(t));
  const said = strip([...s.beats.map((b) => `${b.voiceover} . ${b.onScreen}`), s.caption, s.cta ?? '', (s.hashtags ?? []).join(' ').replace(/#/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2')].join(' . '));
  const shown = strip(s.beats.map((b) => b.visual).join(' . '));
  const facts = strip([req.brief, req.goal ?? '', brand.positioning ?? '', brand.description ?? '', brand.values ?? '', brand.category ?? '', ...evidence].join(' . '));
  const brief = strip(`${req.brief} ${req.goal ?? ''}`);

  // 1. Claims: every product attribute the script states must be the one the brief, the brand or the evidence states.
  for (const g of ATTRIBUTES) {
    const inScript = g.variants.filter((v) => v.re.test(said)); if (!inScript.length) continue;
    const inFacts = g.variants.filter((v) => v.re.test(facts));
    for (const v of inScript.filter((x) => !inFacts.includes(x))) {
      out.push(inFacts.length
        ? { severity: 'major', area: 'claims', detail: `The script says “${v.label}”, but the brief and your facts say “${inFacts.map((x) => x.label).join('” / “')}”. These are different claims.`, fix: `Use “${inFacts[0].label}” exactly as your facts word it, or leave ${g.topic} out`, source: 'rule' }
        : { severity: 'major', area: 'claims', detail: `The script claims “${v.label}”, which is not in the brief, the brand profile or the research.`, fix: `Remove the ${g.topic} claim, or add a source that states it`, source: 'rule' });
    }
  }

  // 2. Time of day: a brief that names a part of the day keeps it (product names such as "Yuzu Morning" are ignored).
  const wanted = PERIODS.filter((p) => p.re.test(brief));
  if (wanted.length && wanted.length < PERIODS.length) {
    const script = `${said} ${shown}`;
    const off = PERIODS.filter((p) => !wanted.includes(p)).map((p) => ({ p, n: countOf(script, p.re) })).filter((x) => x.n > 0);
    const offN = off.reduce((a, x) => a + x.n, 0); const onN = wanted.reduce((a, p) => a + countOf(script, p.re), 0);
    if (offN >= 2 && offN > onN) out.push({ severity: 'major', area: 'brief', detail: `The brief is about the ${wanted.map((p) => p.label).join('/')}, but the script is set in the ${off.map((x) => x.p.label).join('/')} (${offN} mention${offN > 1 ? 's' : ''} in the lines and shots).`, fix: `Set the scenes and lines in the ${wanted.map((p) => p.label).join('/')}, as the brief asks`, source: 'rule' });
  }

  // 3. Serving: show the product the way it is actually used. A cold canned drink is never steaming or poured into a teacup.
  if (COLD.test(facts) && !/ (hot|warm) /.test(brief)) {
    const hot = [...new Set([...`${shown} ${said}`.matchAll(new RegExp(HOT.source, 'g'))].map((m) => m[1]))];
    if (hot.length) out.push({ severity: 'major', area: 'product', detail: `The product is served cold (the brief or your facts say so), but the script shows it ${hot.map((h) => `“${h}”`).join(', ')}.`, fix: 'Show it the way it is really served: cold, from the can or over ice in a glass, condensation instead of steam', source: 'rule' });
  }
  return out;
}

/** The same rules, as lines for the script writer's prompt. */
export const CONSISTENCY_RULES = `- Stay true to the facts: state product attributes (sugar, calories, caffeine, alcohol, vegan, organic…) exactly as the brief or evidence words them ("zero sugar" never becomes "low sugar"), or leave them out.
- Keep the setting the brief names: if it says afternoon, the scenes and lines are in the afternoon (a flavour name like "Morning" is not a time of day).
- Never show the product in a way that contradicts the facts (a cold canned drink is never steaming, in a teacup or a mug). It does not have to be poured or drunk on camera: the shots serve the idea.`;

/** The twist decides the shots: a beat that contradicts it (pouring a can the twist says is never opened) breaks the joke. */
export const TWIST_SHOT_RULE = '- Act the twist out in the visuals and keep every shot consistent with it: if the twist is that the can is never opened, no beat opens, pours or sips it. No stock "pour into a glass" shot unless the idea needs one.';

/**
 * The critic sometimes calls an attribute "invented" that the brief or the facts state ("zero sugar" in a zero-sugar brief).
 * Returns the stated attribute when the issue is only about that, so the false alarm does not use up a revision round.
 */
export function attributeInFacts(detail: string, req: CreativeRequest, brand: BrandDto, evidence: string[]): string | null {
  if (!/not supported|unsupported|invent|never stat|not stat|no evidence|not in the (?:evidence|facts|brief)|not (?:backed|verified|confirmed)|doesn.t (?:say|state|mention)|does not (?:say|state|mention)/i.test(detail)) return null;
  const said = norm(detail);
  const facts = norm([req.brief, req.goal ?? '', brand.positioning ?? '', brand.description ?? '', brand.values ?? '', brand.category ?? '', ...evidence].join(' . '));
  const hits = ATTRIBUTES.flatMap((g) => g.variants).filter((v) => v.re.test(said));
  return hits.length === 1 && hits[0].re.test(facts) ? hits[0].label : null;
}

/**
 * Put the facts' wording back where the script contradicts it ("low-sugar" → "zero sugar" when the facts only say zero sugar).
 * Deterministic: used on the last critique round, when the writer has not fixed it after being told. Returns the text and what changed.
 */
export function alignAttributes(text: string, req: CreativeRequest, brand: BrandDto, evidence: string[]): { text: string; changed: string[] } {
  const names = [brand.name, ...brand.products, ...(req.products ?? [])].filter((x) => x && x.trim().length > 1).map((x) => norm(x).trim());
  const facts = names.reduce((acc, n) => acc.split(` ${n} `).join(' '), norm([req.brief, req.goal ?? '', brand.positioning ?? '', brand.description ?? '', brand.values ?? '', brand.category ?? '', ...evidence].join(' . ')));
  let out = text; const changed: string[] = [];
  for (const g of ATTRIBUTES) {
    const inFacts = g.variants.filter((v) => v.re.test(facts)); if (inFacts.length !== 1) continue;
    for (const v of g.variants.filter((x) => x !== inFacts[0])) {
      const alts = v.re.source.trim().replace(/^\(|\)$/g, '').split('|').map((a) => a.trim().replace(/ /g, '[\\s\\-‐-―]+'));
      const raw = new RegExp(`\\b(?:${alts.join('|')})\\b`, 'gi');
      if (raw.test(out)) {
        const to = inFacts[0].label; // capitalised where it starts a sentence or the text
        out = out.replace(raw, (_m: string, at: number, all: string) => (/(^|[.!?]\s+)$/.test(all.slice(0, at)) ? to[0].toUpperCase() + to.slice(1) : to));
        changed.push(`“${v.label}” → “${to}”`);
      }
    }
  }
  return { text: out, changed: [...new Set(changed)] };
}
