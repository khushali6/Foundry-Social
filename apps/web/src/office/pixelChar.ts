import * as THREE from 'three';

/**
 * Procedural pixel-art characters. Each agent's `appearance` is drawn pixel by pixel onto a 32×44 canvas
 * (big-head chibi proportions: hair, glasses, headphones, cap, hoodie…) and used as a nearest-filtered sprite.
 * Frames are generated lazily per (look, pose) and cached, so animation is just choosing a frame.
 */
export const SPRITE_W = 32; export const SPRITE_H = 44;

export interface Look { skin: string; hair: string; outfit: string; accent: string; hairStyle: string; glasses: boolean; headphones: boolean }
export type ArmPose = 'down' | 'type0' | 'type1' | 'up' | 'wave0' | 'wave1' | 'chin' | 'gesture0' | 'gesture1' | 'point' | 'swing0' | 'swing1' | 'rest';
export type Eyes = 'open' | 'blink' | 'happy' | 'sad' | 'x' | 'up' | 'left' | 'right';
export interface Pose { view: 'f' | 'b'; sit: boolean; l: ArmPose; r: ArmPose; eyes: Eyes; mouth: 0 | 1; legs: 0 | 1 | 2; head: -1 | 0 | 1; dip: 0 | 1 }

const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
function parse(hex: string): [number, number, number] { const h = hex.replace('#', ''); const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0'); return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)]; }
export function shade(hex: string, f: number): string { const [r, g, b] = parse(hex); return f >= 0 ? `rgb(${clamp(r + (255 - r) * f)},${clamp(g + (255 - g) * f)},${clamp(b + (255 - b) * f)})` : `rgb(${clamp(r * (1 + f))},${clamp(g * (1 + f))},${clamp(b * (1 + f))})`; }
const OUT = '#1c1430';

export function poseKey(p: Pose) { return `${p.view}${p.sit ? 's' : 'a'}${p.l}.${p.r}.${p.eyes}${p.mouth}${p.legs}${p.head}${p.dip}`; }

function draw(ctx: CanvasRenderingContext2D, look: Look, p: Pose) {
  const R = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  const blob = (x: number, y: number, w: number, h: number, c: string) => { R(x + 1, y, w - 2, h, c); R(x, y + 1, w, h - 2, c); };
  const outlined = (x: number, y: number, w: number, h: number, c: string) => { blob(x - 1, y - 1, w + 2, h + 2, OUT); blob(x, y, w, h, c); };
  const skin = look.skin; const skinD = shade(skin, -0.18); const hair = look.hair; const hairD = shade(hair, -0.3); const outfit = look.outfit; const outfitD = shade(outfit, -0.28); const accent = look.accent;
  const pants = '#2a2748'; const shoe = '#15122a';
  const hx = 8 + p.head; const hy = 4 + p.dip; // head origin
  const back = p.view === 'b';

  // hair parts that sit behind the head
  if (look.hairStyle === 'bun') outlined(hx + 3, hy - 4, 8, 5, hair);
  if (look.hairStyle === 'ponytail') { outlined(hx + 15, hy + 3, 5, 11, hair); R(hx + 15, hy + 3, 2, 2, accent); }
  if (look.hairStyle === 'long') { outlined(hx - 2, hy + 2, 20, 15, hair); }
  if (back) outlined(hx - 1, hy + 2, 18, 15, hair);

  // legs / lower body
  if (p.sit) { outlined(10, 27, 12, 4, pants); }
  else {
    const lL = p.legs === 1 ? -1 : 0; const lR = p.legs === 2 ? -1 : 0;
    outlined(11, 27, 4, 11 + lL, pants); outlined(17, 27, 4, 11 + lR, pants);
    R(10, 37 + lL, 5, 3, shoe); R(17, 37 + lR, 5, 3, shoe); R(p.legs === 1 ? 14 : 10, 38 + lL, 1, 1, '#3b3560');
  }

  // arms behind torso (swing / down)
  const arm = (side: 'l' | 'r', a: ArmPose) => {
    const L = side === 'l'; const sx = L ? 6 : 22; const hand = (x: number, y: number) => { outlined(x, y, 3, 3, skin); };
    const sleeve = (x: number, y: number, w: number, h: number) => outlined(x, y, w, h, outfit);
    switch (a) {
      case 'down': case 'rest': sleeve(sx, 19, 4, 7); hand(sx + (L ? 0 : 1), 26); break;
      case 'swing0': sleeve(sx, 19, 4, 7); hand(sx + (L ? 0 : 1), L ? 26 : 25); break;
      case 'swing1': sleeve(sx, 19, 4, 7); hand(sx + (L ? 0 : 1), L ? 25 : 26); break;
      case 'type0': case 'type1': { const dy = (a === 'type0') === L ? 0 : 1; sleeve(sx, 19, 4, 5); sleeve(L ? 9 : 17, 23 + dy, 7, 3); hand(L ? 14 : 15, 24 + dy); break; }
      case 'up': sleeve(sx, 12, 4, 8); hand(sx + (L ? -1 : 1), 9); break;
      case 'wave0': case 'wave1': { const dx = a === 'wave0' ? 0 : 1; sleeve(sx, 14, 4, 6); hand(sx + (L ? -1 - dx : 1 + dx), 10); break; }
      case 'chin': sleeve(sx, 19, 4, 4); sleeve(L ? 9 : 17, 21, 6, 3); hand(L ? 12 : 17, 17); break;
      case 'gesture0': case 'gesture1': { const dy = a === 'gesture0' ? 0 : -2; sleeve(sx, 19, 4, 4); sleeve(L ? 2 : 26, 18 + dy, 4, 4); hand(L ? 0 : 28, 16 + dy); break; }
      case 'point': sleeve(sx, 19, 4, 4); sleeve(L ? 2 : 26, 16, 4, 4); hand(L ? 0 : 28, 12); break;
    }
  };
  arm('l', p.l);
  // torso
  outlined(10, 18, 12, 10, outfit);
  R(10, 25, 12, 2, outfitD);
  if (back) { R(13, 20, 6, 4, accent); R(14, 18, 4, 1, shade(outfit, 0.2)); }
  else { R(14, 18, 4, 2, skin); R(13, 18, 1, 3, accent); R(18, 18, 1, 3, accent); R(14, 22, 4, 3, accent); R(15, 23, 2, 1, shade(accent, 0.5)); }
  arm('r', p.r);

  // head
  outlined(hx, hy, 16, 14, back ? hair : skin);
  if (!back) {
    R(hx, hy + 9, 16, 5, skin); R(hx + 1, hy + 13, 14, 1, skinD);
    // hair front
    const cap = look.hairStyle === 'cap';
    if (cap) {
      const capC = shade(accent, -0.55);
      outlined(hx - 1, hy - 3, 18, 8, capC); R(hx + 6, hy - 1, 4, 3, accent); R(hx + 7, hy, 2, 1, shade(accent, 0.5)); outlined(hx + 1, hy + 4, 15, 2, shade(capC, -0.2));
      R(hx - 1, hy + 2, 3, 7, hair); R(hx + 14, hy + 2, 3, 7, hair);
    } else {
      outlined(hx - 1, hy - 3, 18, 8, hair); R(hx - 1, hy + 2, 3, 8, hair); R(hx + 14, hy + 2, 3, 8, hair);
      R(hx + 2, hy + 4, 4, 2, hair); R(hx + 7, hy + 4, 3, 1, hair); R(hx + 11, hy + 4, 3, 2, hair); R(hx + 1, hy, 14, 1, shade(hair, 0.22));
      if (look.hairStyle === 'spiky') { R(hx + 1, hy - 5, 3, 3, hair); R(hx + 5, hy - 6, 3, 4, hair); R(hx + 9, hy - 6, 3, 4, hair); R(hx + 13, hy - 5, 3, 3, hair); }
      if (look.hairStyle === 'long') { R(hx - 3, hy + 6, 3, 10, hair); R(hx + 16, hy + 6, 3, 10, hair); }
    }
    // eyes
    const ey = hy + 7; const lx = hx + 3; const rx = hx + 10; const ox = p.eyes === 'left' ? -1 : p.eyes === 'right' ? 1 : 0; const oy = p.eyes === 'up' ? -1 : 0;
    const eye = (x: number) => {
      switch (p.eyes) {
        case 'blink': R(x, ey + 2, 3, 1, OUT); break;
        case 'happy': R(x, ey + 2, 1, 1, OUT); R(x + 1, ey + 1, 1, 1, OUT); R(x + 2, ey + 2, 1, 1, OUT); break;
        case 'x': R(x, ey, 1, 1, OUT); R(x + 2, ey, 1, 1, OUT); R(x + 1, ey + 1, 1, 1, OUT); R(x, ey + 2, 1, 1, OUT); R(x + 2, ey + 2, 1, 1, OUT); break;
        case 'sad': R(x, ey, 3, 3, OUT); R(x, ey, 1, 1, '#fff'); R(x + (x === lx ? 0 : 0), ey - 1, 3, 1, hairD); break;
        default: R(x + ox, ey + oy, 3, 4, OUT); R(x + ox, ey + oy, 1, 1, '#fff'); R(x + ox + 1, ey + oy + 2, 1, 1, shade(accent, 0.2));
      }
    };
    eye(lx); eye(rx);
    if (look.glasses) { const g = shade(accent, -0.25); for (const x of [lx - 1, rx - 1]) { R(x, ey - 1, 5, 1, g); R(x, ey + 4, 5, 1, g); R(x, ey - 1, 1, 6, g); R(x + 4, ey - 1, 1, 6, g); } R(lx + 4, ey + 1, 4, 1, g); }
    R(hx + 1, hy + 10, 2, 1, 'rgba(255,120,140,.5)'); R(hx + 13, hy + 10, 2, 1, 'rgba(255,120,140,.5)');
    if (p.mouth) { R(hx + 7, hy + 11, 3, 2, '#4a1626'); R(hx + 8, hy + 12, 1, 1, '#e0707e'); } else R(hx + 7, hy + 11, 3, 1, '#7a2e3a');
  } else {
    R(hx + 1, hy, 14, 1, shade(hair, 0.22)); R(hx + 3, hy + 6, 10, 1, hairD);
    if (look.hairStyle === 'cap') { outlined(hx - 1, hy - 3, 18, 9, shade(accent, -0.55)); R(hx + 7, hy + 1, 2, 2, accent); }
    if (look.hairStyle === 'spiky') { R(hx + 1, hy - 5, 3, 3, hair); R(hx + 5, hy - 6, 3, 4, hair); R(hx + 9, hy - 6, 3, 4, hair); R(hx + 13, hy - 5, 3, 3, hair); }
  }
  if (look.headphones) {
    R(hx - 1, hy - 4, 18, 2, OUT); R(hx, hy - 3, 16, 1, accent); R(hx - 2, hy - 2, 2, 8, OUT); R(hx + 16, hy - 2, 2, 8, OUT);
    outlined(hx - 4, hy + 4, 4, 7, accent); outlined(hx + 16, hy + 4, 4, 7, accent); R(hx - 3, hy + 5, 1, 4, shade(accent, 0.45)); R(hx + 17, hy + 5, 1, 4, shade(accent, 0.45));
  }
}

const cache = new Map<string, THREE.CanvasTexture>();
let spriteLinear = true;
/** Chunky mode keeps hard sprite pixels; fine/smooth soften them. */
export function setSpriteFiltering(linear: boolean) { spriteLinear = linear; for (const t of cache.values()) { t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter; t.needsUpdate = true; } }
export function frameTexture(id: string, look: Look, pose: Pose): THREE.CanvasTexture {
  const key = `${id}|${look.skin}${look.hair}${look.outfit}${look.accent}${look.hairStyle}${look.glasses}${look.headphones}|${poseKey(pose)}`;
  let t = cache.get(key); if (t) return t;
  const c = document.createElement('canvas'); c.width = SPRITE_W * 2; c.height = SPRITE_H * 2; // drawn at 2x so linear magnification stays soft rather than blocky
  const ctx = c.getContext('2d')!; ctx.scale(2, 2); draw(ctx, look, pose);
  t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = spriteLinear ? THREE.LinearFilter : THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.anisotropy = 1;
  cache.set(key, t); return t;
}
export const BASE_POSE: Pose = { view: 'f', sit: true, l: 'down', r: 'down', eyes: 'open', mouth: 0, legs: 0, head: 0, dip: 0 };
