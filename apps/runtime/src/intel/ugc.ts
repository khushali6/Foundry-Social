import { UGC_PRESENTER_INFO, ugcStyle, type Beat, type CreativeRequest, type CritiqueIssue, type PolicyFinding, type UgcRequest } from '@foundry/shared';

/**
 * Prompt rules and deterministic checks for product videos in a UGC style. Everything here is a no-op when the request has no
 * `ugc` block, so the normal studio flow is unchanged.
 *
 * The honesty rules matter more than in ordinary posts: UGC persuades because it looks like a real customer talking. A generated
 * "customer" describing results they never had is a fake testimonial (the US FTC's 2024 rule on consumer reviews and testimonials
 * bans them; the EU and UK treat them as unfair practices). So the script may only use first-person experience the owner supplied
 * as real proof, and a generated person is never presented as a customer.
 */

const PRESENTER_SHOT: Record<UgcRequest['presenter'], string> = {
  hands: 'Shot as a first-person smartphone video: only hands and forearms are visible, no face.',
  product: 'No people or body parts in frame: the product alone, on a real surface in a real setting.',
  creator: 'One ordinary-looking adult (not a celebrity or any real, recognisable person) holds or uses the product; they are not speaking to camera.',
};

export const isUgc = (req: CreativeRequest): req is CreativeRequest & { ugc: UgcRequest } => !!req.ugc;

/** Replaces the "spread across archetypes" rule: every concept is the chosen style, so variety comes from angle, setting and hook. */
export function ugcIdeationRules(req: CreativeRequest): string {
  if (!isUgc(req)) return '';
  const u = req.ugc; const s = ugcStyle(u.style)!;
  return [`- This is a ${s.label} product video in a user-generated (UGC) style for “${u.productName}”. Every concept uses this format (archetype "${s.archetype}"): ${s.beats.join(' → ')}.`,
    `- Make the concepts differ in angle, setting, moment of use, who it is for and the opening line — not in format.`,
    `- On screen: ${UGC_PRESENTER_INFO[u.presenter].label.toLowerCase()}. ${PRESENTER_SHOT[u.presenter]}`,
    `- It should feel like something a real person filmed on a phone: casual, specific, one clear benefit. Not a polished commercial.`,
    u.keyBenefit ? `- The owner's main benefit: ${u.keyBenefit}` : '',
    u.proof ? `- Real proof supplied by the owner (the ONLY first-person experience you may use, quoted, not paraphrased into new claims): ${u.proof}` : `- No customer proof was supplied: never write as a customer describing their own results ("I've been using…", "my skin…", "changed my life").`,
  ].filter(Boolean).join('\n');
}

export function ugcScriptRules(req: CreativeRequest): string {
  if (!isUgc(req)) return '';
  const u = req.ugc; const s = ugcStyle(u.style)!;
  return [`UGC PRODUCT VIDEO RULES (${s.label}, ${UGC_PRESENTER_INFO[u.presenter].label.toLowerCase()}):`,
    `- Follow this beat structure: ${s.beats.map((b, i) => `${i + 1}. ${b}`).join(' ')}`,
    `- Show “${u.productName}” in the first beat and say or show its name within the first 5 seconds.`,
    `- The first beat has short on-screen text (most people watch without sound). Keep every on-screen line to 7 words or fewer.`,
    `- Voice-over: conversational, short sentences, the way a person talks to a friend. No ad-speak ("revolutionary", "game-changer").`,
    `- Every "visual" describes a phone-shot scene with the product clearly visible. ${PRESENTER_SHOT[u.presenter]}`,
    u.proof ? `- The only customer words you may use are these, quoted and attributed as a customer's words (never as the narrator's own experience): ${u.proof}` : `- Do not write first-person product experience or results ("I've been using", "my skin", "I can't live without"). Speak about the product, not as a customer.`,
    u.presenter === 'creator' ? '- The person on screen is AI-generated: never give them a name, a backstory or a personal result.' : '',
    '- The call to action is soft and specific (e.g. where to get it), not pushy.',
  ].filter(Boolean).join('\n');
}

export function ugcCritiqueRules(req: CreativeRequest): string {
  if (!isUgc(req)) return '';
  return `This is a UGC-style product video (${ugcStyle(req.ugc.style)!.label}). Also flag as major: the product not visible in the first beat; first-person experience or results that are not in the owner's proof${req.ugc.proof ? ` ("${req.ugc.proof.slice(0, 300)}")` : ' (none was supplied)'}; anything that presents a generated person as a real customer; a polished-ad tone that does not feel like a real person filmed it.`;
}

/** Added to every image/video prompt: phone-shot realism, the presenter, and fidelity to the product photos. */
export function ugcMediaSuffix(req: CreativeRequest, kind: 'image' | 'video'): string {
  if (!isUgc(req)) return '';
  const u = req.ugc;
  return [`Authentic smartphone ${kind === 'video' ? 'video, slightly handheld' : 'photo'}, natural light, real home or everyday setting, vertical framing.`, PRESENTER_SHOT[u.presenter],
    `The product is “${u.productName}”: show it exactly as in the reference photos — same shape, colours, proportions, packaging and label. Do not redesign it or add other branded products.`].join(' ');
}

const FIRST_PERSON = /\b(i(?:'ve| have)? (?:been )?(?:using|used|tried|bought|switched)|i (?:love|swear by|can'?t live without|couldn'?t believe)|changed my (?:life|routine|skin|mornings?)|my (?:skin|hair|kids?|husband|wife|results?|acne|wrinkles|pain|sleep) (?:is|are|has|have|feels?|looks?|got)|holy grail|obsessed with)\b/i;
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

/** Deterministic UGC checks run with the normal script rules (they also gate the approval card's open issues). */
export function ugcRuleCheck(beats: Beat[], caption: string, req: CreativeRequest): CritiqueIssue[] {
  if (!isUgc(req)) return [];
  const u = req.ugc; const out: CritiqueIssue[] = [];
  const proof = new Set(norm(u.proof ?? ''));
  const sentences = [...beats.flatMap((b) => [b.voiceover, b.onScreen]), caption].flatMap((t) => (t || '').split(/(?<=[.!?])\s+/)).filter((x) => FIRST_PERSON.test(x));
  for (const s of sentences) {
    const w = norm(s); const quoted = proof.size > 0 && w.length > 0 && w.filter((x) => proof.has(x)).length / w.length >= 0.6;
    if (!quoted) { out.push({ severity: 'major', area: 'honesty', detail: `First-person experience that is not from your real proof: “${s.trim().slice(0, 140)}”`, fix: u.proof ? 'Quote the real customer words you supplied, attributed to the customer, or talk about the product instead' : 'Talk about the product rather than as a customer, or add a real customer quote as proof', source: 'rule' }); break; }
  }
  const first = beats[0];
  if (first) {
    const name = norm(u.productName); const early = beats.slice(0, 2).map((b) => `${b.visual} ${b.onScreen} ${b.voiceover}`).join(' ').toLowerCase();
    if (!/\bproduct\b/.test(early) && !name.some((t) => t.length > 2 && early.includes(t))) out.push({ severity: 'minor', area: 'ugc', detail: 'The product is not clearly shown or named in the opening beats', fix: `Show ${u.productName} in the first beat`, source: 'rule' });
    if (!first.onScreen.trim()) out.push({ severity: 'minor', area: 'ugc', detail: 'The first beat has no on-screen text, so the hook is lost for people watching without sound', fix: 'Add a short on-screen line to the first beat', source: 'rule' });
  }
  return out;
}

/** Platform and consumer-protection notes specific to UGC-style product videos. */
export function ugcPolicy(req: CreativeRequest): PolicyFinding[] {
  if (!isUgc(req)) return [];
  const u = req.ugc; const f: PolicyFinding[] = [];
  if (u.presenter === 'creator') f.push({ key: 'synthetic_person', severity: 'major', detail: 'The video shows an AI-generated person using the product.', fix: 'Label the post as AI-generated and never present the person as a real customer or reviewer (the FTC’s 2024 rule on fake reviews and testimonials, and similar EU/UK rules, prohibit that).' });
  if (u.style === 'review') f.push({ key: 'testimonial_permission', severity: 'info', detail: 'The video quotes a customer review.', fix: 'Have the customer’s permission to quote them, keep their words accurate, and do not use a review that is not representative.' });
  if (u.style === 'before_after') f.push({ key: 'typical_result', severity: 'info', detail: 'Before/after results must be real and typical.', fix: 'Show only a result you have on record and that customers can normally expect; add “results vary” where they do.' });
  return f;
}
