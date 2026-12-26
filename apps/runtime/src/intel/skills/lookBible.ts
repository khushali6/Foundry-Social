import type { BrandDto, CreativeRequest } from '@ovelle/shared';

/**
 * Look bible: one visual spec per project, added to every image and video prompt so all shots of a post share one theme
 * (the same light, palette, camera and — when someone appears — the same person), and so the footage reads as filmed,
 * not generated.
 *
 * Adapted from vargHQ's MIT-licensed `ai-ugc-ad-video`, `varg-consistent-characters` and `varg-video-prompting` skills:
 * one identity sheet reused on every shot, one lighting condition, a named camera character (handheld tremor, autofocus
 * hunts, sensor noise), real skin, and positive locks ("exactly two arms and two hands"). docs/SKILLS.md lists the sources.
 *
 * Deterministic: the choices are seeded by the project id, so every shot (and every re-generation) of one project gets the
 * same look, while the next project gets a different one. A light or setting named in the concept always wins over the seed.
 */
export interface LookBible { light: string; camera: string; palette: string; person: string | null; realism: string; locks: string; summary: string }

const LIGHTS: [RegExp, string][] = [
  [/\b(sunrise|dawn|early morning|morning)\b/i, 'soft early-morning daylight through a window'],
  [/\b(golden hour|sunset|late afternoon)\b/i, 'warm low late-afternoon sun from the side'],
  [/\b(night|evening|after dark|candle|lamp)\b/i, 'warm practical lamps in the evening, slightly underexposed'],
  [/\b(overcast|cloudy|rain|rainy|grey day)\b/i, 'soft overcast daylight'],
  [/\b(outdoor|outside|park|street|beach|garden|trail)\b/i, 'open shade outdoors on a bright day'],
  [/\b(studio|backdrop|seamless)\b/i, 'one large soft window-like source from the side'],
];
const SEED_LIGHTS = ['soft overcast daylight through a window', 'warm late-afternoon sun from the side', 'even morning daylight from a north-facing window', 'warm practical lamps in the evening, slightly underexposed', 'open shade outdoors on a bright day'];
const WARDROBE = ['a faded grey crewneck with a small mark on the cuff', 'an oatmeal knit sweater with the sleeves pushed up', 'a navy overshirt over a plain white tee', 'a washed black hoodie with frayed drawstrings', 'an olive canvas jacket with one pocket flap tucked in', 'a cream cardigan missing one button', 'a rust-coloured cotton shirt, top button open', 'a striped long-sleeve tee, slightly wrinkled'];
/** Who the person is, concretely enough that every clip draws the same one (live test: "the same person" with only a jacket named came back as a woman, then a man). */
const IDENTITY = ['a woman with shoulder-length wavy dark-brown hair, light olive skin and a few freckles', 'a man with short curly black hair, a trimmed beard and deep brown skin', 'a woman with a straight black bob, fringe, and light warm-toned skin', 'a man with short sandy-blond hair, light stubble and fair skin', 'a woman with long dark curly hair tied back loosely and medium brown skin', 'a man with neat short dark hair, clean-shaven, light tan skin, thin glasses', 'a woman with a short pixie cut in auburn and pale skin', 'a man with wavy chestnut hair to the jaw and medium skin'];
const HANDS = ['short unpolished nails and a thin silver ring', 'a plain watch with a worn leather strap', 'short nails and a knit sleeve at the wrist', 'a faint plaster on one knuckle and a cotton cuff', 'a hair tie on the wrist and short nails'];

/** FNV-1a: stable across runs and machines. */
function seed(s: string): number { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
const pick = <T>(list: T[], n: number, salt: number) => list[(n + salt * 7919) % list.length];

/** An age band for the person on screen that matches who the video is for (the skill: age matches the claim). */
export function ageFor(text: string): string | null {
  const t = text.toLowerCase();
  const r = t.match(/\b(1[89]|[2-7]\d)\s*(?:-|–|to)\s*([2-8]\d)\b/); if (r) { const mid = Math.floor((Number(r[1]) + Number(r[2])) / 2); return `in their ${mid < 20 ? 'late teens' : `${['early', 'mid', 'late'][Math.min(2, Math.floor((mid % 10) / 4))]} ${Math.floor(mid / 10) * 10}s`}`; }
  const o = t.match(/\b(?:over|aged?|age)\s*(\d{2})\b/); if (o) return `in their ${Math.floor(Number(o[1]) / 10) * 10}s`;
  if (/\b(students?|gen ?z|college)\b/.test(t)) return 'in their early 20s';
  if (/\b(new (?:parents|moms?|dads?)|parents|moms?|dads?|mothers?|fathers?)\b/.test(t)) return 'in their 30s';
  if (/\b(retirees?|seniors?|grandparents?)\b/.test(t)) return 'in their late 60s';
  return null;
}

/** A role the idea depends on decides the outfit (a cooking-show parody needs a chef). With a random outfit the live test's chef came out
 * as a man in a grey sweatshirt in a home kitchen, and the joke was gone. */
const ROLES: [RegExp, string][] = [
  [/\b(chefs?|cooking show|cooking-show)\b/i, "a chef's white double-breasted jacket"],
  [/\b(judges?|courtroom)\b/i, "a judge's black robe"],
  [/\b(detectives?|investigators?|crime scene|autopsy)\b/i, 'a detective\'s trench coat'],
  [/\b(scientists?|lab coat|laboratory)\b/i, 'a white lab coat and safety glasses'],
  [/\b(doctors?|surgeons?|nurses?)\b/i, 'medical scrubs'],
  [/\b(news ?anchors?|newsreaders?|reporters?)\b/i, 'a sharp blazer, like a TV news anchor'],
  [/\b(baristas?)\b/i, "a barista's apron"],
  [/\b(waiters?|sommeliers?|butlers?)\b/i, 'a waiter\'s black waistcoat and white shirt'],
  [/\b(astronauts?)\b/i, 'an astronaut suit'],
  [/\b(referees?)\b/i, "a referee's striped shirt"],
  [/\b(coach|personal trainer|gym trainer)\b/i, 'sportswear with a whistle'],
  [/\b(magicians?)\b/i, "a magician's black suit"],
];
export function roleOutfit(text: string): string | null { return ROLES.find(([rx]) => rx.test(text))?.[1] ?? null; }

export function lookBible(i: { projectId: string; brand: BrandDto; req: CreativeRequest; concept: { tone?: string; visual?: string; title?: string } | null; hasReferences?: boolean; /** The script's own shot descriptions: a light named there is used when the concept names none. */ scriptText?: string }): LookBible {
  const n = seed(i.projectId); const ugc = i.req.ugc ?? null; const text = `${i.concept?.visual ?? ''} ${i.concept?.tone ?? ''} ${i.concept?.title ?? ''}`;
  const light = LIGHTS.find(([rx]) => rx.test(text))?.[1] ?? LIGHTS.find(([rx]) => rx.test(i.scriptText ?? ''))?.[1] ?? pick(SEED_LIGHTS, n, 1);
  const phone = !!ugc;
  const steady = !phone && ['read_along', 'explainer', 'whats_the_difference', 'candlestick'].includes(i.req.theme ?? '');
  const camera = steady
    ? 'Locked-off tripod shot: no camera shake, at most one slow push-in, steady focus, even exposure.'
    : phone
    ? 'Shot on a phone held at arm\'s length: slight handheld micro-tremor, an occasional autofocus hunt, mild wide-angle distortion, light sensor noise in the shadows, phone exposure — no cinematic shallow depth of field.'
    : 'Handheld 35mm-equivalent lens at eye level: gentle natural sway, focus that breathes when the subject moves, faint film grain, true-to-life exposure.';
  const palette = `A restrained, natural palette taken from the setting${ugc ? ' and the product' : ''}${i.hasReferences ? ', matching the colours of the reference images' : ''}; no heavy colour grade.`;
  const age = ageFor(`${i.req.audience ?? ''} ${i.brand.audience ?? ''}`);
  let person: string | null = null;
  if (ugc?.presenter === 'hands') person = `The same pair of hands in every shot: ${pick(HANDS, n, 2)}; exactly two hands with five fingers each.`;
  else if (ugc?.presenter !== 'product') person = `If a person appears, it is the same person in every shot: ${pick(IDENTITY, n, 4)}${age ? `, ${age}` : ''}, wearing ${roleOutfit(`${text} ${i.scriptText ?? ''}`) ?? pick(WARDROBE, n, 3)} — never a different person, gender or hairstyle from shot to shot; real skin texture with pores and fine lines, natural flyaway hair, no beauty smoothing; exactly two arms and two hands, five fingers each.`;
  const realism = 'Make it look filmed, not generated: the setting each shot describes, real and lived-in, with a little everyday clutter, believable slightly imperfect framing, physically consistent shadows and reflections, real material textures; no glow, no lens flares, no HDR halo, no waxy or plastic-looking skin, nothing floating, no perfect symmetry.';
  const locks = `Keep across every shot of this post: the same ${ugc ? 'room, ' : ''}light (${light}), palette and camera${person ? ', and the same person' : ''}.${ugc ? ` The product looks identical in every shot; any label text is spelled exactly as on the real product.` : ''}`;
  const summary = [`light: ${light}`, phone ? 'camera: handheld phone' : 'camera: handheld 35mm', person ? (ugc?.presenter === 'hands' ? 'same hands every shot' : `same person every shot${age ? ` (${age})` : ''}`) : 'no people'].join(' · ');
  return { light, camera, palette, person, realism, locks, summary };
}

/** The look bible as one prompt paragraph for an image or video model. */
export function lookPrompt(l: LookBible, kind: 'image' | 'video'): string {
  return [`Light: ${l.light}.`, kind === 'video' ? l.camera : l.camera.replace(/^Shot on a phone held at arm's length:.*$/, 'A phone photo taken at arm\'s length: natural exposure, a little sensor noise, mild wide-angle.').replace(/^Handheld 35mm-equivalent lens.*$/, 'A photograph on a 35mm-equivalent lens at eye level: natural exposure, faint grain, a real moment rather than a staged pack shot.'), l.palette, l.person ?? '', l.realism, l.locks].filter(Boolean).join(' ');
}

/**
 * The compact form used in video prompts. The shot itself comes first in the prompt and this follows it, so the model reads the
 * action before the look: light, one camera character, the person and the continuity locks, in about 600 characters instead of 1,400.
 */
export function lookShot(l: LookBible): string {
  return [`Light: ${l.light}.`, `Camera: ${l.camera}`, l.person ?? '', 'Looks filmed, not generated: real textures, physically consistent shadows, no glow or waxy skin.', l.locks].filter(Boolean).join(' ');
}
/** Negative prompts as quality control: the faults video models repeat most. Product packaging keeps its own real label. */
export const VIDEO_NEGATIVES = 'Avoid: watermark, added captions or on-screen text, invented logos, warped faces, extra fingers or limbs, distorted hands, blurry edges, objects floating or morphing.';
