import { useMemo } from 'react';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * Real-scale office furniture (metres), modelled in code with bevelled geometry and PBR materials.
 * Proportions follow common office standards: desk top 0.75 m, seat 0.47 m, 27" monitors.
 * Material textures (wood grain, fabric weave, brushed metal, stone) are generated procedurally — original work, MIT.
 */
type V3 = [number, number, number];

/* ───────────── procedural PBR textures ───────────── */
function canvasTex(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true, repeat: [number, number] = [1, 1]) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h; draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** Long-grain wood: banded rings, pores and figure. Returns colour + roughness maps. */
export function woodMaps(base: [number, number, number], seed = 3) {
  const r = rnd(seed); const W = 1024; const H = 256;
  const rings = Array.from({ length: 40 }, () => [r() * H, 1 + r() * 4, 0.5 + r() * 0.5] as const);
  const color = canvasTex(W, H, (c) => {
    const [h, s, l] = base; c.fillStyle = `hsl(${h} ${s}% ${l}%)`; c.fillRect(0, 0, W, H);
    for (const [y, th, a] of rings) { c.strokeStyle = `hsla(${h - 4} ${s + 6}% ${l - 12}% / ${0.18 * a})`; c.lineWidth = th; c.beginPath(); for (let x = 0; x <= W; x += 16) c.lineTo(x, y + Math.sin(x / 140 + y) * 6 + Math.sin(x / 37) * 1.5); c.stroke(); }
    for (let i = 0; i < 2200; i++) { c.fillStyle = `hsla(${h - 6} ${s}% ${l - 18}% / ${0.12 + r() * 0.15})`; c.fillRect(r() * W, r() * H, 6 + r() * 18, 0.8); }
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, 'rgba(255,255,255,.04)'); g.addColorStop(0.5, 'rgba(0,0,0,.05)'); g.addColorStop(1, 'rgba(255,255,255,.04)'); c.fillStyle = g; c.fillRect(0, 0, W, H);
  });
  const rough = canvasTex(256, 64, (c) => { c.fillStyle = '#8a8a8a'; c.fillRect(0, 0, 256, 64); for (let i = 0; i < 500; i++) { c.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${0},${0},0.05)`; c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.06)'; c.fillRect(r() * 256, r() * 64, 10 + r() * 30, 1); } }, false);
  return { color, rough };
}
export function fabricMaps(rgb: string, seed = 5) {
  const r = rnd(seed);
  const color = canvasTex(256, 256, (c) => { c.fillStyle = rgb; c.fillRect(0, 0, 256, 256); for (let y = 0; y < 256; y += 2) { c.fillStyle = `rgba(0,0,0,${0.05 + (y % 4 ? 0.03 : 0)})`; c.fillRect(0, y, 256, 1); } for (let x = 0; x < 256; x += 2) { c.fillStyle = 'rgba(255,255,255,.035)'; c.fillRect(x, 0, 1, 256); } for (let i = 0; i < 900; i++) { c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.06)'; c.fillRect(r() * 256, r() * 256, 2, 2); } }, true, [4, 4]);
  const bump = canvasTex(128, 128, (c) => { c.fillStyle = '#808080'; c.fillRect(0, 0, 128, 128); for (let y = 0; y < 128; y += 2) { c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, y, 128, 1); } for (let x = 0; x < 128; x += 2) { c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(x, 0, 1, 128); } }, false, [8, 8]);
  return { color, bump };
}
export function brushedMaps() {
  const r = rnd(9);
  return canvasTex(512, 64, (c) => { c.fillStyle = '#7c7c7c'; c.fillRect(0, 0, 512, 64); for (let i = 0; i < 1400; i++) { c.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.08)'; c.fillRect(r() * 512, r() * 64, 20 + r() * 80, 0.6); } }, false);
}

/** Shared, cached materials (one instance each). */
let MATS: ReturnType<typeof buildMats> | null = null;
function buildMats() {
  const oak = woodMaps([32, 42, 52], 3); const walnut = woodMaps([24, 38, 30], 7); const fab = fabricMaps('#3a4152', 11); const fabWarm = fabricMaps('#6b5b4b', 13); const brushed = brushedMaps();
  return {
    oak: new THREE.MeshStandardMaterial({ map: oak.color, roughnessMap: oak.rough, roughness: 0.62, metalness: 0, envMapIntensity: 0.9 }),
    walnut: new THREE.MeshStandardMaterial({ map: walnut.color, roughnessMap: walnut.rough, roughness: 0.58, metalness: 0, envMapIntensity: 0.9 }),
    steel: new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.38, metalness: 0.85, roughnessMap: brushed, envMapIntensity: 1.1 }),
    alu: new THREE.MeshStandardMaterial({ color: '#c3c8d0', roughness: 0.3, metalness: 1, roughnessMap: brushed, envMapIntensity: 1.2 }),
    plastic: new THREE.MeshStandardMaterial({ color: '#15171c', roughness: 0.45, metalness: 0.05 }),
    plasticLight: new THREE.MeshStandardMaterial({ color: '#d9dde3', roughness: 0.5, metalness: 0 }),
    keycap: new THREE.MeshStandardMaterial({ color: '#2a2d33', roughness: 0.6, metalness: 0 }),
    fabric: new THREE.MeshStandardMaterial({ map: fab.color, bumpMap: fab.bump, bumpScale: 0.6, roughness: 0.95, metalness: 0, sheen: 0 } as THREE.MeshStandardMaterialParameters),
    fabricWarm: new THREE.MeshStandardMaterial({ map: fabWarm.color, bumpMap: fabWarm.bump, bumpScale: 0.6, roughness: 0.95, metalness: 0 }),
    mesh: new THREE.MeshPhysicalMaterial({ color: '#20242c', roughness: 0.7, metalness: 0.1, transparent: true, opacity: 0.92 }),
    ceramic: new THREE.MeshPhysicalMaterial({ color: '#f1efe9', roughness: 0.25, metalness: 0, clearcoat: 0.6 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.85 }),
    lampShade: new THREE.MeshStandardMaterial({ color: '#e9e4da', roughness: 0.5, emissive: '#ffd8a0', emissiveIntensity: 0.6 }),
    paper: new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.9 }),
    soil: new THREE.MeshStandardMaterial({ color: '#2d2119', roughness: 1 }),
    leaf: new THREE.MeshStandardMaterial({ color: '#3e7d48', roughness: 0.6, side: THREE.DoubleSide }),
    pot: new THREE.MeshPhysicalMaterial({ color: '#d8d2c6', roughness: 0.55, clearcoat: 0.3 }),
  };
}
export const mats = () => (MATS ??= buildMats());

const rb = (w: number, h: number, d: number, r = 0.01, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
const geoCache = new Map<string, THREE.BufferGeometry>();
const g = (key: string, make: () => THREE.BufferGeometry) => { let x = geoCache.get(key); if (!x) { x = make(); geoCache.set(key, x); } return x; };
function M({ geo, mat, p = [0, 0, 0], r = [0, 0, 0], s, cast = true }: { geo: THREE.BufferGeometry; mat: THREE.Material; p?: V3; r?: V3; s?: V3; cast?: boolean }) {
  return <mesh geometry={geo} material={mat} position={p} rotation={r} scale={s} castShadow={cast} receiveShadow />;
}

/* ───────────── desk ───────────── */
export const DESK = { w: 1.6, d: 0.8, h: 0.75, top: 0.028 };
/** Bench desk: oak top on black steel sled legs, modesty panel and cable tray on the far side. Origin = floor centre; worker sits on −z. */
export function DeskFrame() {
  const m = mats(); const { w, d, h, top } = DESK; const legX = w / 2 - 0.08;
  const sled = (x: number) => (
    <group key={x} position={[x, 0, 0]}>
      <M geo={g('leg-v', () => rb(0.05, h - top, 0.05, 0.008))} mat={m.steel} p={[0, (h - top) / 2, -d / 2 + 0.1]} />
      <M geo={g('leg-v', () => rb(0.05, h - top, 0.05, 0.008))} mat={m.steel} p={[0, (h - top) / 2, d / 2 - 0.1]} />
      <M geo={g('leg-foot', () => rb(0.05, 0.03, d - 0.12, 0.008))} mat={m.steel} p={[0, 0.015, 0]} />
      <M geo={g('leg-top', () => rb(0.05, 0.04, d - 0.12, 0.008))} mat={m.steel} p={[0, h - top - 0.02, 0]} />
      {[-1, 1].map((k) => <M key={k} geo={g('glide', () => new THREE.CylinderGeometry(0.018, 0.02, 0.01, 12))} mat={m.rubber} p={[0, 0.005, k * (d / 2 - 0.1)]} cast={false} />)}
    </group>
  );
  return (
    <group>
      <M geo={g('desk-top', () => rb(w, top, d, 0.012, 4))} mat={m.oak} p={[0, h - top / 2, 0]} />
      {sled(-legX)}{sled(legX)}
      <M geo={g('desk-rail', () => rb(w - 0.2, 0.04, 0.03, 0.006))} mat={m.steel} p={[0, h - top - 0.03, d / 2 - 0.12]} />
      <M geo={g('modesty', () => rb(w - 0.24, 0.34, 0.016, 0.006))} mat={m.walnut} p={[0, h - top - 0.22, d / 2 - 0.08]} />
      <M geo={g('tray', () => rb(w - 0.5, 0.07, 0.14, 0.006))} mat={m.steel} p={[0, h - top - 0.07, d / 2 - 0.2]} />
    </group>
  );
}

/** 27" monitor (0.61 × 0.36 m panel) on an aluminium stand. Screen faces −z (towards the worker). `children` render on the panel. */
export function Monitor({ p, rotY = 0, screen, scale = 1 }: { p: V3; rotY?: number; screen: THREE.Texture; scale?: number }) {
  const m = mats(); const W = 0.54, H = 0.31; // 24" panel
  return (
    <group position={p} rotation={[0, rotY, 0]} scale={scale}>
      <M geo={g('mon-base', () => rb(0.24, 0.012, 0.18, 0.005))} mat={m.alu} p={[0, 0.006, 0.02]} />
      <M geo={g('mon-neck', () => rb(0.05, 0.22, 0.02, 0.006))} mat={m.alu} p={[0, 0.12, 0.06]} r={[-0.12, 0, 0]} />
      <group position={[0, 0.27, 0.035]} rotation={[0.06, Math.PI, 0]}>
        <M geo={g('mon-shell', () => rb(W + 0.012, H + 0.012, 0.022, 0.006))} mat={m.plastic} />
        <M geo={g('mon-back', () => rb(0.32, 0.2, 0.03, 0.02))} mat={m.plastic} p={[0, -0.02, -0.02]} />
        <mesh position={[0, 0, 0.0115]}><planeGeometry args={[W, H]} /><meshBasicMaterial map={screen} toneMapped={false} /></mesh>
      </group>
    </group>
  );
}

/** Keyboard with individual keycaps (instanced). */
export function Keyboard({ p, rotY = 0 }: { p: V3; rotY?: number }) {
  const m = mats();
  const keys = useMemo(() => {
    const inst = new THREE.InstancedMesh(g('key', () => rb(0.016, 0.008, 0.016, 0.003, 2)), m.keycap, 76); const o = new THREE.Object3D(); let i = 0;
    for (let row = 0; row < 5; row++) for (let col = 0; col < 15 && i < 76; col++) { o.position.set(-0.13 + col * 0.0186, 0.016, -0.04 + row * 0.019); o.updateMatrix(); inst.setMatrixAt(i++, o.matrix); }
    inst.position.set(0, 0, 0); inst.castShadow = true; return inst;
  }, [m]);
  return (
    <group position={p} rotation={[0, rotY, 0]}>
      <M geo={g('kb', () => rb(0.3, 0.014, 0.12, 0.004))} mat={m.alu} p={[0, 0.007, 0]} />
      <primitive object={keys} />
      <group position={[0.21, 0, 0.01]}><M geo={g('mouse', () => new THREE.SphereGeometry(0.028, 16, 10).scale(0.85, 0.42, 1.35))} mat={m.plastic} p={[0, 0.011, 0]} /></group>
      <M geo={g('pad', () => rb(0.25, 0.003, 0.2, 0.003))} mat={m.rubber} p={[0.2, 0.0015, 0.0]} cast={false} />
    </group>
  );
}

export function Mug({ p }: { p: V3 }) {
  const m = mats();
  return <group position={p}><M geo={g('mug', () => new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.038, 0), new THREE.Vector2(0.04, 0.005), new THREE.Vector2(0.041, 0.095), new THREE.Vector2(0.036, 0.095), new THREE.Vector2(0.035, 0.01), new THREE.Vector2(0, 0.01)], 24))} mat={m.ceramic} />
    <M geo={g('mug-h', () => new THREE.TorusGeometry(0.022, 0.006, 8, 16, Math.PI))} mat={m.ceramic} p={[0.041, 0.05, 0]} r={[0, 0, -Math.PI / 2]} /></group>;
}
export function DeskLamp({ p, rotY = 0 }: { p: V3; rotY?: number }) {
  const m = mats();
  return (
    <group position={p} rotation={[0, rotY, 0]}>
      <M geo={g('lamp-base', () => new THREE.CylinderGeometry(0.06, 0.07, 0.018, 24))} mat={m.steel} p={[0, 0.009, 0]} />
      <M geo={g('lamp-arm1', () => new THREE.CylinderGeometry(0.008, 0.008, 0.34, 8))} mat={m.steel} p={[0, 0.17, -0.04]} r={[0.25, 0, 0]} />
      <M geo={g('lamp-arm2', () => new THREE.CylinderGeometry(0.008, 0.008, 0.28, 8))} mat={m.steel} p={[0, 0.34, 0.04]} r={[-0.9, 0, 0]} />
      <group position={[0, 0.39, 0.15]} rotation={[0.6, 0, 0]}><M geo={g('lamp-shade', () => new THREE.CylinderGeometry(0.03, 0.065, 0.1, 24, 1, true))} mat={m.lampShade} /></group>
    </group>
  );
}
export function Papers({ p, rotY = 0 }: { p: V3; rotY?: number }) {
  const m = mats();
  return <group position={p} rotation={[0, rotY, 0]}>{[0, 1, 2].map((i) => <M key={i} geo={g('paper', () => new THREE.BoxGeometry(0.21, 0.002, 0.297))} mat={m.paper} p={[i * 0.006, 0.001 + i * 0.002, i * 0.004]} r={[0, i * 0.08, 0]} cast={false} />)}</group>;
}
/** Small succulent in a ceramic pot (leaves are bent planes). */
export function DeskPlant({ p }: { p: V3 }) {
  const m = mats();
  const leaves = useMemo(() => Array.from({ length: 11 }, (_, i) => ({ a: (i / 11) * Math.PI * 2 + i * 0.3, t: 0.5 + (i % 3) * 0.25, l: 0.07 + (i % 4) * 0.015 })), []);
  return (
    <group position={p}>
      <M geo={g('dpot', () => new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(0.045, 0), new THREE.Vector2(0.055, 0.09), new THREE.Vector2(0.05, 0.09), new THREE.Vector2(0, 0.085)], 20))} mat={m.pot} />
      {leaves.map((lf, i) => <group key={i} position={[0, 0.088, 0]} rotation={[0, lf.a, 0]}><M geo={g('dleaf', () => new THREE.SphereGeometry(1, 8, 6).scale(0.012, 0.05, 0.006).translate(0, 0.05, 0))} mat={m.leaf} r={[lf.t, 0, 0]} s={[1, lf.l / 0.07, 1]} /></group>)}
    </group>
  );
}

/* ───────────── office chair ───────────── */
/** Task chair: cushioned seat (0.47 m), contoured mesh back, padded arms, gas lift, five-star base with casters. Faces +z (the sitter looks along +z). */
export function OfficeChair({ p, rotY = 0, recline = 0 }: { p: V3; rotY?: number; recline?: number }) {
  const m = mats();
  const star = useMemo(() => Array.from({ length: 5 }, (_, i) => (i / 5) * Math.PI * 2 + Math.PI / 10), []);
  return (
    <group position={p} rotation={[0, rotY, 0]}>
      {star.map((a, i) => (
        <group key={i} rotation={[0, a, 0]}>
          <M geo={g('star-arm', () => rb(0.3, 0.035, 0.05, 0.012))} mat={m.steel} p={[0.15, 0.085, 0]} r={[0, 0, 0.08]} />
          <group position={[0.29, 0.035, 0]}><M geo={g('caster', () => new THREE.CylinderGeometry(0.03, 0.03, 0.028, 16).rotateX(Math.PI / 2))} mat={m.rubber} p={[0, 0, 0]} /><M geo={g('caster-f', () => rb(0.04, 0.03, 0.03, 0.006))} mat={m.steel} p={[0, 0.03, 0]} /></group>
        </group>
      ))}
      <M geo={g('hub', () => new THREE.CylinderGeometry(0.045, 0.055, 0.06, 20))} mat={m.steel} p={[0, 0.09, 0]} />
      <M geo={g('gas', () => new THREE.CylinderGeometry(0.022, 0.026, 0.26, 16))} mat={m.alu} p={[0, 0.25, 0]} />
      <M geo={g('mech', () => rb(0.26, 0.05, 0.24, 0.01))} mat={m.steel} p={[0, 0.39, 0]} />
      <M geo={g('seat', () => rb(0.5, 0.07, 0.48, 0.03, 4))} mat={m.fabric} p={[0, 0.44, 0.01]} />
      <group position={[0, 0.42, -0.25]} rotation={[-0.12 - recline, 0, 0]}>
        <M geo={g('spine', () => rb(0.06, 0.32, 0.03, 0.01))} mat={m.steel} p={[0, 0.1, -0.02]} />
        <M geo={g('back-frame', () => rb(0.48, 0.58, 0.035, 0.05, 4))} mat={m.plastic} p={[0, 0.5, -0.02]} />
        <M geo={g('back-mesh', () => rb(0.44, 0.52, 0.02, 0.045, 4))} mat={m.mesh} p={[0, 0.5, 0.0]} />
        <M geo={g('lumbar', () => rb(0.36, 0.08, 0.03, 0.02))} mat={m.plastic} p={[0, 0.32, 0.012]} />
      </group>
      {[-1, 1].map((k) => (
        <group key={k} position={[k * 0.27, 0.42, -0.04]}>
          <M geo={g('arm-post', () => rb(0.03, 0.22, 0.05, 0.01))} mat={m.steel} p={[0, 0.11, 0]} />
          <M geo={g('arm-pad', () => rb(0.07, 0.03, 0.26, 0.012))} mat={m.plastic} p={[0, 0.235, 0.04]} />
        </group>
      ))}
    </group>
  );
}

/* ───────────── lounge / meeting ───────────── */
export function RoundTable({ p, r = 0.45, h = 0.42 }: { p: V3; r?: number; h?: number }) {
  const m = mats();
  return (
    <group position={p}>
      <M geo={g(`rt-top-${r}`, () => new THREE.CylinderGeometry(r, r, 0.03, 48))} mat={m.walnut} p={[0, h - 0.015, 0]} />
      <M geo={g('rt-stem', () => new THREE.CylinderGeometry(0.03, 0.03, h - 0.03, 16))} mat={m.steel} p={[0, (h - 0.03) / 2, 0]} />
      <M geo={g(`rt-base-${r}`, () => new THREE.CylinderGeometry(r * 0.5, r * 0.55, 0.02, 40))} mat={m.steel} p={[0, 0.01, 0]} />
    </group>
  );
}
export function MeetingTable({ p, w = 2.6, d = 1.1 }: { p: V3; w?: number; d?: number }) {
  const m = mats(); const h = 0.75;
  return (
    <group position={p}>
      <M geo={g(`mt-top-${w}`, () => rb(w, 0.04, d, 0.02, 4))} mat={m.walnut} p={[0, h - 0.02, 0]} />
      {[-1, 1].map((k) => <M key={k} geo={g('mt-leg', () => rb(0.08, h - 0.04, d * 0.7, 0.02))} mat={m.steel} p={[k * (w / 2 - 0.35), (h - 0.04) / 2, 0]} />)}
      <M geo={g(`mt-beam-${w}`, () => rb(w - 0.7, 0.06, 0.06, 0.01))} mat={m.steel} p={[0, h - 0.1, 0]} />
    </group>
  );
}
/** Wall shelving unit with instanced books (varied heights, spines and lean). */
export function Shelving({ p, rotY = 0, w = 1.8, h = 2.2, seed = 1 }: { p: V3; rotY?: number; w?: number; h?: number; seed?: number }) {
  const m = mats(); const shelves = 5; const d = 0.35;
  const books = useMemo(() => {
    const r = rnd(seed + 1); const cols = ['#7b3b2f', '#2f4a6b', '#c9b48a', '#38563f', '#8c6d3f', '#5b4a7a', '#d8d2c4', '#a2432e', '#1f2a3a'];
    const inst = new THREE.InstancedMesh(g('book', () => rb(1, 1, 1, 0.04, 1)), new THREE.MeshStandardMaterial({ roughness: 0.8 }), 150); const o = new THREE.Object3D(); const c = new THREE.Color(); let i = 0;
    for (let s = 0; s < shelves - 1; s++) { let x = -w / 2 + 0.06; const y0 = 0.08 + (s * (h - 0.1)) / (shelves - 1) + 0.022; while (x < w / 2 - 0.08 && i < 150) { if (r() < 0.12) { x += 0.08 + r() * 0.12; continue; } const bw = 0.022 + r() * 0.025; const bh = 0.2 + r() * 0.12; const lean = r() < 0.1 ? 0.25 : 0; o.position.set(x + bw / 2, y0 + bh / 2, 0.02); o.rotation.set(0, 0, lean); o.scale.set(bw, bh, 0.16 + r() * 0.06); o.updateMatrix(); inst.setMatrixAt(i, o.matrix); inst.setColorAt(i, c.set(cols[Math.floor(r() * cols.length)])); i++; x += bw + 0.003; } }
    inst.count = i; inst.castShadow = true; inst.receiveShadow = true; return inst;
  }, [w, h, seed]);
  return (
    <group position={p} rotation={[0, rotY, 0]}>
      {[-1, 1].map((k) => <M key={k} geo={g(`sh-side-${h}`, () => rb(0.03, h, d, 0.006))} mat={m.walnut} p={[k * (w / 2 - 0.015), h / 2, 0]} />)}
      {Array.from({ length: shelves }, (_, s) => <M key={s} geo={g(`sh-board-${w}`, () => rb(w - 0.03, 0.022, d, 0.004))} mat={m.walnut} p={[0, 0.08 + (s * (h - 0.1)) / (shelves - 1), 0]} />)}
      <M geo={g(`sh-back-${w}-${h}`, () => new THREE.BoxGeometry(w - 0.03, h, 0.01))} mat={m.oak} p={[0, h / 2, -d / 2 + 0.005]} />
      <primitive object={books} />
    </group>
  );
}
/** Large floor planter (ceramic pot); foliage comes from the CC-BY Khronos plant model where available. */
export function Planter({ p, r = 0.22, h = 0.5 }: { p: V3; r?: number; h?: number }) {
  const m = mats();
  return <group position={p}><M geo={g(`planter-${r}-${h}`, () => new THREE.LatheGeometry([new THREE.Vector2(0, 0), new THREE.Vector2(r * 0.8, 0), new THREE.Vector2(r, h * 0.9), new THREE.Vector2(r * 1.02, h), new THREE.Vector2(r * 0.95, h), new THREE.Vector2(0, h - 0.04)], 32))} mat={m.pot} /><M geo={g(`soil-${r}`, () => new THREE.CircleGeometry(r * 0.93, 24).rotateX(-Math.PI / 2))} mat={m.soil} p={[0, h - 0.03, 0]} cast={false} /></group>;
}
