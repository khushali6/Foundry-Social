import { createHash } from 'node:crypto';

/** Deterministic, local text utilities. No network, no model: the platform must work with no paid API configured. */

export const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
export const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[‘’‛`´]/g, "'").replace(/[“”„]/g, '"').replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim();
export const normKey = (s: string) => norm(s).replace(/[^\p{L}\p{N} ]+/gu, '').replace(/\s+/g, ' ').trim();

/** An excerpt is grounded only if it literally appears in the source text (after whitespace/quote normalisation) and is long enough to mean something. */
export function groundExcerpt(excerpt: string, sourceText: string): { grounded: boolean; location: number | null } {
  const e = norm(excerpt).replace(/^["'.…\s-]+|["'.…\s-]+$/g, '');
  if (e.length < 12) return { grounded: false, location: null };
  const i = norm(sourceText).indexOf(e);
  return i >= 0 ? { grounded: true, location: i } : { grounded: false, location: null };
}

export function sentences(text: string): string[] {
  return text.replace(/\r/g, '').split(/\n+/).flatMap((line) => line.split(/(?<=[.!?])\s+(?=[\p{Lu}\p{N}"'(])/u)).map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length >= 20 && s.length <= 400 && /\p{L}{3}/u.test(s));
}

export const STOP = new Set(('a an the and or but if then else of to in on at for from by with without about as is are was were be been being am it its this that these those there here i me my we our you your he she they them their his her him ' +
  'do does did done doing have has had having not no nor so too very can could should would will just than also into over under out up down off again more most some such only own same other any each few both all ' +
  'what which who whom whose when where why how one two get got like really u ur im dont its thats ive youre theyre cant wont isnt arent wasnt didnt doesnt pls please thanks thank lol omg yes yeah ok okay ' +
  'el la los las de del y que en un una es por con para se lo le al su sus como mas pero ya muy si no ' +
  'le la les des du de et que qui est un une pour pas sur au aux avec ce ces dans par plus ' +
  'der die das und ist nicht ein eine zu mit von den dem auf für sich auch es ich du ' +
  'hai ka ki ke ko se me hi ho bhi nahi kya tha aur ek yeh ye woh wo').split(/\s+/));

export const tokens = (s: string) => (norm(s).match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).map((t) => t.replace(/'s$/, '')).filter((t) => t.length > 2 && !STOP.has(t) && !/^\d+$/.test(t));
export const jaccard = (a: Iterable<string>, b: Iterable<string>) => { const A = new Set(a); const B = new Set(b); if (!A.size || !B.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); };
export const overlap = (a: Iterable<string>, b: Iterable<string>) => { const A = new Set(a); const B = new Set(b); if (!A.size) return 0; let i = 0; for (const x of A) if (B.has(x)) i++; return i / A.size; };

/* ── sentiment: small lexicon + emoji + negation (aggregate signal only; documented as approximate) ── */
const POS = new Set('love loved loving lovely like liked best great good amazing awesome delicious yummy tasty favourite favorite perfect nice happy fun funny hilarious cute beautiful wow excellent brilliant fantastic incredible enjoy enjoyed recommend wonderful crave craving addicted iconic legend legendary nostalgia nostalgic classic fresh smooth satisfying sweet win winner'.split(' '));
const NEG = new Set('hate hated bad worst awful terrible disgusting gross boring expensive overpriced pricey cheap fake disappointed disappointing disappointment sad angry annoying horrible poor stale shrink shrinkflation smaller tiny unhealthy sugar sugary scam waste rip ripoff broken missing problem issue issues complaint refund never stopped melted bland'.split(' '));
const NEGATORS = new Set(['not', 'no', 'never', "don't", 'dont', "doesn't", 'doesnt', "isn't", 'isnt', "wasn't", 'wasnt', 'nahi', 'nope']);
const POS_EMO = /[\u{1F600}-\u{1F606}\u{1F609}\u{1F60A}\u{1F60D}\u{1F618}\u{1F929}\u{1F970}\u{1F44F}\u{1F44D}\u{2764}\u{1F525}\u{1F64C}\u{1F60B}\u{1F923}\u{1F602}]/gu;
const NEG_EMO = /[\u{1F620}\u{1F621}\u{1F624}\u{1F44E}\u{1F622}\u{1F62D}\u{1F612}\u{1F644}\u{1F92E}\u{1F92C}]/gu;
export function sentiment(text: string): number {
  const words = norm(text).match(/[\p{L}']+/gu) ?? [];
  let s = 0; let n = 0;
  words.forEach((w, i) => { const neg = NEGATORS.has(words[i - 1] ?? '') || NEGATORS.has(words[i - 2] ?? ''); if (POS.has(w)) { s += neg ? -1 : 1; n++; } else if (NEG.has(w)) { s += neg ? 0.5 : -1; n++; } });
  const pe = (text.match(POS_EMO) ?? []).length; const ne = (text.match(NEG_EMO) ?? []).length; s += pe * 0.8 - ne * 0.8; n += pe + ne;
  return n ? Math.max(-1, Math.min(1, s / Math.max(2, n))) : 0;
}

/* ── language: script first, then stop-word votes ── */
const LANG_WORDS: Record<string, string[]> = {
  en: ['the', 'and', 'is', 'this', 'you', 'that', 'it', 'for', 'with', 'my'], es: ['el', 'la', 'que', 'de', 'y', 'es', 'por', 'muy', 'con', 'para'], fr: ['le', 'la', 'et', 'est', 'les', 'des', 'pour', 'pas', 'une', 'avec'],
  de: ['der', 'die', 'und', 'ist', 'nicht', 'das', 'ich', 'mit', 'ein', 'zu'], pt: ['o', 'que', 'de', 'é', 'não', 'um', 'uma', 'com', 'para', 'muito'], it: ['il', 'che', 'di', 'è', 'non', 'per', 'una', 'con', 'molto', 'sono'],
  hi_latn: ['hai', 'ka', 'ki', 'ke', 'nahi', 'kya', 'bhi', 'yaar', 'bhai', 'mast', 'accha', 'ekdum'], id: ['yang', 'dan', 'ini', 'itu', 'tidak', 'saya', 'enak', 'banget', 'sih', 'aja'],
};
export function detectLanguage(text: string): string {
  if (/[ऀ-ॿ]/.test(text)) return 'hi'; if (/[؀-ۿ]/.test(text)) return 'ar'; if (/[Ѐ-ӿ]/.test(text)) return 'ru';
  if (/[぀-ヿ]/.test(text)) return 'ja'; if (/[一-鿿]/.test(text)) return 'zh'; if (/[가-힯]/.test(text)) return 'ko'; if (/[฀-๿]/.test(text)) return 'th';
  if (/[ঀ-৿]/.test(text)) return 'bn'; if (/[஀-௿]/.test(text)) return 'ta';
  const w = norm(text).match(/[\p{L}]+/gu) ?? []; if (w.length < 2) return 'und';
  let best = 'und'; let bestN = 0;
  for (const [l, list] of Object.entries(LANG_WORDS)) { const n = w.filter((x) => list.includes(x)).length; if (n > bestN) { bestN = n; best = l; } }
  return bestN >= 1 ? (best === 'hi_latn' ? 'hi-Latn' : best) : 'und';
}

/** Remove personal data from comment text before it is stored or shown: emails, phone numbers, links and @handles. */
export function redactPII(text: string): string {
  return text.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]').replace(/https?:\/\/\S+|www\.\S+/gi, '[link]').replace(/(?<![\w@])@[\w.]{2,30}/g, '@user').replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, '[phone]').slice(0, 1000);
}

const Q_START = /^(how|what|where|when|why|which|who|can|could|does|do|did|is|are|will|would|should|any|kab|kya|kaha|kahan|kaise|kyun|donde|cuando|como|por que|est-ce|wo|wann|warum)\b/i;
export const isQuestion = (t: string) => /\?/.test(t) || Q_START.test(t.trim());
const OBJECTION = /\b(too expensive|expensive|overpriced|pricey|price (hike|increase)|not worth|rip ?off|smaller|shrink|shrinkflation|less (chocolate|quantity)|stopped buying|won'?t buy|unhealthy|too (sweet|sugary)|sugar|palm oil|fake|boycott|disappointed|disappointing|tastes? (different|bad)|not the same|used to be better|melted|stale|allerg)/i;
export const isObjection = (t: string) => OBJECTION.test(t);

export const hashtags = (s: string) => [...new Set((s.match(/#[\p{L}\p{N}_]+/gu) ?? []).map((h) => h.toLowerCase()))];
export const hookOf = (caption: string) => { const first = caption.split(/\n|(?<=[.!?])\s/)[0]?.trim() ?? ''; return first.length > 140 ? `${first.slice(0, 137)}…` : first; };

/** Deterministic theme clustering for short texts: seed themes from the most frequent informative terms/bigrams, assign each text to its best theme. */
/** Words too generic to name a theme of conversation (they would group unrelated comments). */
const GENERIC = new Set('bar bars buy bought back coming come get getting got make made new good great nice want need know think see look looking time day days still ever always really thing things way much many lot lots people someone everyone anyone guys today tonight week year years please pls one two first last little big best better okay sure literally actually'.split(' '));
export function clusterThemes(docs: { id: string; text: string }[], maxThemes = 8, minCount = 2, exclude: string[] = []): { theme: string; terms: string[]; members: string[] }[] {
  const ex = new Set([...GENERIC, ...exclude.flatMap((x) => tokens(x))]);
  const toks = docs.map((d) => ({ id: d.id, t: tokens(d.text).filter((w) => !ex.has(w)) }));
  const df = new Map<string, number>();
  for (const d of toks) { const seen = new Set<string>(); d.t.forEach((w, i) => { seen.add(w); if (i > 0) seen.add(`${d.t[i - 1]} ${w}`); }); for (const s of seen) df.set(s, (df.get(s) ?? 0) + 1); }
  const tooCommon = Math.max(minCount + 1, docs.length * 0.45);
  const ranked = [...df.entries()].filter(([, n]) => n >= minCount && n <= tooCommon).sort((a, b) => b[1] - a[1] || (b[0].includes(' ') ? 1 : 0) - (a[0].includes(' ') ? 1 : 0) || a[0].localeCompare(b[0]));
  const seeds: string[] = [];
  for (const [term] of ranked) { if (seeds.length >= maxThemes) break; if (seeds.some((s) => s.split(' ').some((p) => term.split(' ').includes(p)))) continue; seeds.push(term); }
  const themes = seeds.map((s) => ({ theme: s, terms: new Set(s.split(' ')), members: [] as string[] }));
  for (const d of toks) {
    const set = new Set(d.t); let best: (typeof themes)[number] | null = null; let bs = 0;
    for (const th of themes) { const sc = [...th.terms].filter((x) => set.has(x)).length / th.terms.size; if (sc > bs) { bs = sc; best = th; } }
    if (best && bs >= 0.5) best.members.push(d.id);
  }
  // enrich terms with co-occurring words for readability
  return themes.filter((t) => t.members.length >= minCount).map((t) => {
    const co = new Map<string, number>(); for (const id of t.members) for (const w of new Set(toks.find((d) => d.id === id)!.t)) if (!t.terms.has(w)) co.set(w, (co.get(w) ?? 0) + 1);
    const extra = [...co.entries()].filter(([, n]) => n >= Math.max(2, t.members.length * 0.3)).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);
    return { theme: t.theme, terms: [...t.terms, ...extra], members: t.members };
  }).sort((a, b) => b.members.length - a.members.length);
}

export const median = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const csvCell = (v: unknown) => { const s = v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v); const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export const toCsv = (rows: Record<string, unknown>[], cols?: string[]) => { const c = cols ?? [...new Set(rows.flatMap((r) => Object.keys(r)))]; return [c.join(','), ...rows.map((r) => c.map((k) => csvCell(r[k])).join(','))].join('\n'); };
