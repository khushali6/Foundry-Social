/**
 * Creative devices: HOW a short video surprises, on top of its format (archetype). The archetype says what kind of video it is
 * (tutorial, skit, day in the life); the device says what makes someone stop, laugh, rewatch or send it on. A brand that keeps
 * posting the same device (live test: a pretty sunset montage with a slogan, twice) bores its audience, so each project spreads its
 * ideas across devices and leans away from the ones this brand used recently. Nothing here promises reach: these are craft tools.
 */
export interface Device { id: string; label: string; how: string; funny?: boolean; twist?: boolean }

export const DEVICES: Device[] = [
  { id: 'twist_ending', label: 'Twist ending', how: 'Everything sets up one reading; the last beat flips it. Plant one small clue early so the twist feels fair on a rewatch.', twist: true },
  { id: 'misdirection', label: 'Genre misdirection', how: 'Open as a completely different kind of video (nature documentary, horror trailer, cooking show, true crime) and pivot to the product.', twist: true, funny: true },
  { id: 'deadpan', label: 'Deadpan absurdity', how: 'An absurd situation played completely straight. Nobody in the video acknowledges how strange it is.', funny: true },
  { id: 'relatable_pain', label: 'Relatable pain, exaggerated', how: 'A tiny everyday frustration your audience knows well, blown up to dramatic proportions, then solved simply.', funny: true },
  { id: 'escalation', label: 'Escalation', how: 'Each beat is bigger or sillier than the last, until the final one tops them all.', funny: true },
  { id: 'personification', label: 'The object talks', how: 'The product, a rival object or the problem itself has a voice and an opinion (its point of view, its inner monologue).', funny: true },
  { id: 'pov', label: 'POV', how: '"POV: you…" A first-person situation the viewer instantly recognises as their own life.' },
  { id: 'expectation_reality', label: 'Expectation vs reality', how: 'Two contrasting takes on the same moment, side by side or one after the other.', funny: true },
  { id: 'pattern_break', label: 'Pattern break', how: 'Repeat a pattern two or three times so the viewer predicts the next one, then break it.', twist: true, funny: true },
  { id: 'mini_mystery', label: 'Mini mystery', how: 'The hook asks a question or shows something odd; the answer lands only at the end, so people watch to the end.', twist: true },
  { id: 'loop', label: 'Seamless loop', how: 'The last line or shot leads straight back into the first, so the video plays again before people notice.', twist: true },
  { id: 'role_reversal', label: 'Role reversal', how: 'Swap who is who: the customer serves the brand, the kid explains to the parent, the pet judges the owner.', funny: true, twist: true },
  { id: 'ad_parody', label: 'Ad parody', how: 'Parody an over-the-top ad cliché (slow-motion pour, dramatic narrator, infomercial) and undercut it.', funny: true },
  { id: 'hot_take', label: 'Hot take', how: 'Open with a bold, playful opinion people want to argue with in the comments, then back it up honestly.' },
  { id: 'sensory', label: 'Sensory close-up', how: 'Satisfying sound and texture up close (the pop, the fizz, the pour), with a small surprise in the sequence.' },
];
const BY_ID = new Map(DEVICES.map((d) => [d.id, d]));
export const deviceOf = (id: string | null | undefined): Device | null => (id ? BY_ID.get(String(id).trim().toLowerCase().replace(/[\s-]+/g, '_')) ?? null : null);

/**
 * The devices to offer this project, freshest first: never-used ones, then the ones used longest ago. The list always keeps at
 * least two funny and two twist devices near the top, so every set of ideas has some that make people laugh and some they don't
 * see coming. `recent` is this brand's devices, newest first.
 */
export function freshDevices(recent: (string | null | undefined)[], n = 8): Device[] {
  const order = new Map<string, number>(); recent.forEach((d, i) => { const id = deviceOf(d)?.id; if (id && !order.has(id)) order.set(id, i); });
  const ranked = [...DEVICES].sort((a, b) => (order.has(a.id) ? 1000 - order.get(a.id)! : -1) - (order.has(b.id) ? 1000 - order.get(b.id)! : -1));
  const pick = new Set<Device>([...ranked.filter((d) => d.funny).slice(0, 2), ...ranked.filter((d) => d.twist).slice(0, 2)]);
  for (const d of ranked) { if (pick.size >= Math.max(n, 4)) break; pick.add(d); }
  return ranked.filter((d) => pick.has(d));
}
/** The devices this brand used in its last few projects, newest first (to lean away from). */
export const recentDevices = (past: { device?: string | null }[], n = 6) => [...new Set(past.map((p) => deviceOf(p.device)?.id).filter((x): x is string => !!x))].slice(0, n);

/** A plain mood piece (pretty shots, a slogan, no turn) is not an idea: these words with no twist give it away. */
export const MOOD_ONLY = /\b(unwind\w*|relax\w*|enjoy(?:ing)? (?:the|a|your) moment|moments? of (?:calm|peace)|peace(?:ful)?|seren\w*|tranquil\w*|vibes?|aesthetic|savou?r\w*|embrace\w*|soothing|a sip away)\b/i;
