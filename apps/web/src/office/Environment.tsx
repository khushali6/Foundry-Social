import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { FLOOR, LOUNGE_SOFA, MEETING_RUG, TV_UNIT } from '@ovelle/shared';
import { useStore } from '../store';
import { canvasTexture, floorTexture, markReady, neonTexture, panelTexture, redraw, redrawNeon, wrapText } from './materials';
import { KHR, asset } from './models';
import { MeetingTable, OfficeChair, Planter, RoundTable, Shelving } from './furniture';
import { StudioZones } from './StudioZones';
import { useGLTF } from '@react-three/drei';

const M = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
type V3 = [number, number, number];
function Box({ p, s, m, r = [0, 0, 0], shadow = true }: { p: V3; s: V3; m: THREE.Material; r?: V3; shadow?: boolean }) { return <mesh position={p} rotation={r} material={m} castShadow={shadow} receiveShadow><boxGeometry args={s} /></mesh>; }
const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe4ff', transparent: true, opacity: 0.08, roughness: 0.04, metalness: 0, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 });
const frameMat = M('#f7f7f3', { metalness: 0.1, roughness: 0.5 });
const dark = M('#d4d4d0');
const W = { x0: FLOOR.minX, x1: FLOOR.maxX, z0: FLOOR.minZ, z1: FLOOR.maxZ }; const CX = (W.x0 + W.x1) / 2; const CZ = (W.z0 + W.z1) / 2; const LX = W.x1 - W.x0; const LZ = W.z1 - W.z0;
const WALL_H = 3.6;
let _rug: THREE.Texture | null = null; let _rug2: THREE.Texture | null = null;
const rugTexFn = (a: string, b: string) => { const cv = document.createElement('canvas'); cv.width = cv.height = 256; const c = cv.getContext('2d')!; c.fillStyle = a; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 6000; i++) { c.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.05)'; c.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5); } c.strokeStyle = b; c.lineWidth = 6; c.strokeRect(14, 14, 228, 228); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

const neonM = (c: string, i = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), toneMapped: false });
function Strip({ p, s, c, i = 1.4 }: { p: V3; s: V3; c: string; i?: number }) { const m = useMemo(() => neonM(c, i), [c, i]); return c === '#ffe2b8' ? <mesh position={p} material={m}><boxGeometry args={s} /></mesh> : null; }
const CYAN = '#add3e5'; const VIOLET = '#ffd6aa';

/** Polished stone floor with real planar reflections (high quality) or a plain PBR floor (light mode). */
function Floor({ reflective }: { reflective: boolean }) {
  const tex = useMemo(() => floorTexture(LX / 2.4, LZ / 2.4), []);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[CX, 0, CZ]} receiveShadow>
        <planeGeometry args={[LX, LZ]} />
        <meshPhysicalMaterial map={tex} roughness={0.32} metalness={0} clearcoat={reflective ? 0.35 : 0} clearcoatRoughness={0.25} envMapIntensity={0.9} />
      </mesh>
      <Box p={[CX, -0.26, CZ]} s={[LX + 0.4, 0.5, LZ + 0.4]} m={M('#eaeae6')} shadow={false} />
    </>
  );
}

/** Glass curtain wall on z = minZ with the city beyond, plus glass railings on the two open edges. */
function Perimeter() {
  const posts = Array.from({ length: 7 }, (_, i) => W.x0 + (i * LX) / 6);
  const rails = (len: number) => Array.from({ length: Math.round(len / 2.5) + 1 }, (_, i) => -len / 2 + (i * len) / Math.round(len / 2.5));
  return (
    <>
      <group position={[CX, 0, W.z0]}>
        <Box p={[0, 0.45, 0]} s={[LX, 0.9, 0.3]} m={M('#ffffff', { roughness: 0.6, metalness: 0.05 })} />
        <Strip p={[0, 0.93, 0.1]} s={[LX, 0.03, 0.03]} c={CYAN} i={1.2} />
        <mesh position={[0, 0.9 + (WALL_H - 0.9) / 2, 0]} material={glass}><planeGeometry args={[LX, WALL_H - 0.9]} /></mesh>
        {posts.map((x) => <Box key={x} p={[x - CX, WALL_H / 2, 0]} s={[0.14, WALL_H, 0.2]} m={frameMat} shadow={false} />)}
        <Box p={[0, WALL_H, 0]} s={[LX, 0.16, 0.26]} m={frameMat} shadow={false} /><Strip p={[0, WALL_H - 0.1, 0.1]} s={[LX, 0.03, 0.03]} c={VIOLET} i={1.1} />
      </group>
      <group position={[W.x1, 0, CZ]}>
        <mesh position={[0, 0.8, 0]} material={glass}><boxGeometry args={[0.04, 1.2, LZ]} /></mesh><Box p={[0, 1.4, 0]} s={[0.1, 0.07, LZ]} m={frameMat} /><Box p={[0, 0.1, 0]} s={[0.26, 0.2, LZ]} m={M('#eaeae6')} />
        {rails(LZ).map((z) => <Box key={z} p={[0, 0.7, z]} s={[0.1, 1.4, 0.1]} m={frameMat} />)}<Strip p={[0, 1.45, 0]} s={[0.03, 0.025, LZ]} c={CYAN} i={1} />
      </group>
      <group position={[CX, 0, W.z1]}>
        <mesh position={[0, 0.8, 0]} material={glass}><boxGeometry args={[LX, 1.2, 0.04]} /></mesh><Box p={[0, 1.4, 0]} s={[LX, 0.07, 0.1]} m={frameMat} /><Box p={[0, 0.1, 0]} s={[LX, 0.2, 0.26]} m={M('#eaeae6')} />
        {rails(LX).map((x) => <Box key={x} p={[x, 0.7, 0]} s={[0.1, 1.4, 0.1]} m={frameMat} />)}<Strip p={[0, 1.45, 0]} s={[LX, 0.025, 0.03]} c={VIOLET} i={1} />
      </group>
    </>
  );
}

/** Dark panelled wall on x = minX with vertical light strips; TV, shelves and vending machine mount to it. */
function LeftWall() {
  const tex = useMemo(() => panelTexture(LZ / 2, WALL_H / 2), []);
  const strips: number[] = [];
  return (
    <group position={[W.x0, 0, CZ]}>
      <mesh position={[0.02, WALL_H / 2, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow><planeGeometry args={[LZ, WALL_H]} /><meshStandardMaterial map={tex} roughness={0.6} metalness={0.05} color="#ffffff" /></mesh>
      <Box p={[-0.12, WALL_H / 2, 0]} s={[0.26, WALL_H, LZ]} m={M('#eaeae6')} shadow={false} />
      <Box p={[0.1, WALL_H, 0]} s={[0.4, 0.16, LZ]} m={frameMat} shadow={false} />
      <Strip p={[0.2, WALL_H - 0.12, 0]} s={[0.03, 0.04, LZ]} c={VIOLET} i={1.2} /><Strip p={[0.08, 0.3, 0]} s={[0.04, 0.03, LZ]} c={CYAN} i={1.1} />
      {strips.map((z) => <group key={z} position={[0.06, 2.3, z - CZ]}><Strip p={[0, 0, 0]} s={[0.03, 3.0, 0.05]} c={z < 4 ? VIOLET : CYAN} i={0.9} /><pointLight position={[0.9, 0, 0]} intensity={4} distance={5} color={z < 4 ? VIOLET : CYAN} /></group>)}
      {[[-1.1 - CZ + 0, 3.6], [4.4 - CZ + 0, 3.2]].map(([z, y], i) => <group key={i} position={[0.07, y as number, z as number]}><Box p={[0, 0, 0]} s={[0.05, 0.7, 1.1]} m={M('#1a1a1a')} shadow={false} /><mesh position={[0.03, 0, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[1.0, 0.6]} /><meshBasicMaterial color={i ? CYAN : VIOLET} toneMapped={false} transparent opacity={0.32} /></mesh></group>)}
    </group>
  );
}

/** Presentation screen on the media wall: live current-mission board from backend state (nothing decorative). */
function MissionTV() {
  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const st = useStore.getState(); const list = Object.values(st.workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const wf = list.find((x) => ['planning', 'running', 'paused', 'needs_attention'].includes(x.status)) ?? list[0];
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#ffffff'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8,6,30,.72)'; ctx.fillRect(28, 28, w - 56, h - 56);
    ctx.fillStyle = '#4d4d4d'; ctx.font = '700 30px "Inter Tight Variable", system-ui'; ctx.fillText('CURRENT MISSION', 56, 84);
    if (!wf) { ctx.fillStyle = '#1a1a1a'; ctx.font = '700 46px "Inter Tight Variable", system-ui'; ctx.fillText('No active mission', 56, 170); ctx.fillStyle = '#4d4d4d'; ctx.font = '500 28px "Inter Tight Variable", system-ui'; ctx.fillText('Give your team an objective.', 56, 220); return; }
    ctx.fillStyle = '#1a1a1a'; ctx.font = '700 44px "Inter Tight Variable", system-ui'; wrapText(ctx, wf.title, 56, 150, w - 112, 52, 2);
    const color = wf.status === 'completed' ? '#304801' : wf.status === 'failed' ? '#c4320a' : wf.status === 'needs_attention' ? '#ffba09' : '#505cf9';
    ctx.fillStyle = color; ctx.font = '700 28px "Inter Tight Variable", system-ui'; ctx.fillText(wf.status.replace('_', ' ').toUpperCase(), 56, 300);
    ctx.fillStyle = '#eaeae6'; ctx.fillRect(56, 330, w - 112, 28); ctx.fillStyle = color; ctx.fillRect(56, 330, (w - 112) * wf.progress, 28);
    ctx.fillStyle = '#1a1a1a'; ctx.font = '700 34px "Inter Tight Variable", system-ui'; ctx.textAlign = 'right'; ctx.fillText(`${Math.round(wf.progress * 100)}%`, w - 56, 300); ctx.textAlign = 'left';
    const done = wf.tasks.filter((t) => t.status === 'done').length; ctx.font = '500 26px "Inter Tight Variable", system-ui'; ctx.fillStyle = '#4d4d4d'; ctx.fillText(`${done}/${wf.tasks.length} tasks done · ${wf.tokensUsed.toLocaleString()} tokens`, 56, 410);
  };
  const tex = useMemo(() => canvasTexture(768, 440, draw), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let t: ReturnType<typeof setTimeout> | null = null; const unsub = useStore.subscribe((s, p) => { if (s.workflows !== p.workflows && !t) t = setTimeout(() => { t = null; redraw(tex, draw); }, 300); }); return () => { unsub(); if (t) clearTimeout(t); }; }, [tex]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={[W.x0 + 0.06, 0, TV_UNIT.z]} rotation={[0, Math.PI / 2, 0]}>
      <mesh position={[0, 1.55, 0.03]} castShadow><boxGeometry args={[1.95, 1.12, 0.04]} /><meshStandardMaterial color="#0d0f13" roughness={0.35} metalness={0.4} /></mesh>
      <mesh position={[0, 1.55, 0.052]}><planeGeometry args={[1.88, 1.06]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      <mesh position={[0, 0.25, 0.22]} castShadow receiveShadow><boxGeometry args={[2.2, 0.5, 0.42]} /><meshStandardMaterial color="#2a2219" roughness={0.6} /></mesh>
      <pointLight position={[0, 1.4, 1.2]} intensity={3} distance={4} color="#fff4e6" />
    </group>
  );
}

function TaskBoard() {
  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const st = useStore.getState(); const list = Object.values(st.workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const wf = list.find((x) => ['planning', 'running', 'paused', 'needs_attention'].includes(x.status)) ?? list[0];
    const F = '"Inter Tight Variable", "Inter Tight", system-ui';
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#0f1f35'; ctx.font = `600 28px ${F}`; ctx.fillText('Task board', 24, 46);
    if (!wf) {
      // no brief yet: the board shows who does what when one starts, not an empty sheet
      ctx.fillStyle = '#5d6d84'; ctx.font = `500 20px ${F}`; ctx.fillText('When you run a brief', 24, 82);
      [['Noah', 'Researches the brand', '#4f86c6'], ['Mira', 'Pitches twelve ideas', '#e07a52'], ['Ava', 'Checks every script', '#3aa18f'], ['Leo', 'Films and cuts', '#6b7fa6']].forEach(([n, t, c], i) => {
        const y = 138 + i * 62; ctx.fillStyle = '#eef3f8'; ctx.beginPath(); ctx.roundRect(20, y - 34, w - 40, 50, 12); ctx.fill();
        ctx.fillStyle = c; ctx.beginPath(); ctx.arc(46, y - 9, 9, 0, 7); ctx.fill();
        ctx.fillStyle = '#0f1f35'; ctx.font = `600 22px ${F}`; ctx.fillText(n, 68, y - 1); const nw = ctx.measureText(n).width;
        ctx.fillStyle = '#3d4f66'; ctx.font = `500 22px ${F}`; ctx.fillText(t, 80 + nw, y - 1);
      });
      return;
    }
    wf.tasks.slice(0, 9).forEach((t, i) => { const y = 84 + i * 36; ctx.fillStyle = t.status === 'done' ? '#16a34a' : t.status === 'running' ? '#7c3aed' : t.status === 'failed' ? '#dc2626' : t.status === 'waiting_approval' ? '#d97706' : '#94a3b8'; ctx.beginPath(); ctx.arc(34, y - 7, 8, 0, 7); ctx.fill(); ctx.fillStyle = '#1e1b4b'; ctx.font = '500 20px system-ui'; ctx.fillText(`${st.agents[t.agentId]?.name ?? '?'} · ${t.title.length > 30 ? `${t.title.slice(0, 29)}…` : t.title}`, 54, y); });
  };
  const tex = useMemo(() => canvasTexture(640, 420, draw), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let t: ReturnType<typeof setTimeout> | null = null; const unsub = useStore.subscribe((s, p) => { if (s.workflows !== p.workflows && !t) t = setTimeout(() => { t = null; redraw(tex, draw); }, 300); }); return () => { unsub(); if (t) clearTimeout(t); }; }, [tex]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={[6.0, 2.05, W.z0 + 0.22]}>
      <Box p={[0, 0, -0.02]} s={[3.0, 1.9, 0.08]} m={M('#d4d4d0', { metalness: 0.1 })} shadow={false} />
      <mesh position={[0, 0, 0.03]}><planeGeometry args={[2.88, 1.78]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
    </group>
  );
}

function CorkBoard() {
  const notes = [['#ffba09', -0.5, 0.3], ['#e3c7de', 0.0, 0.5], ['#add3e5', 0.45, 0.1], ['#c9f5e6', -0.2, -0.3], ['#ffd27a', 0.4, -0.35]] as const;
  return (
    <group position={[8.6, 2.0, W.z0 + 0.22]}>
      <Box p={[0, 0, 0]} s={[1.6, 1.6, 0.08]} m={M('#a87848')} shadow={false} />
      {notes.map(([c, x, y], i) => <mesh key={i} position={[x, y, 0.06]} rotation={[0, 0, (i - 2) * 0.08]}><planeGeometry args={[0.32, 0.32]} /><meshBasicMaterial color={c} toneMapped={false} /></mesh>)}
    </group>
  );
}
function NeonSign() {
  const tex = useMemo(() => neonTexture(), []);
  const mat = useRef<THREE.MeshBasicMaterial>(null!);
  useEffect(() => { let live = true; void Promise.all([document.fonts?.load('700 120px "Inter Tight Variable"'), markReady]).then(() => { if (live) redrawNeon(tex); }); return () => { live = false; }; }, [tex]);
  // mounted on the inside of the glass, below the top frame, so no post or rail crosses the letters
  return <mesh position={[2.2, 2.95, W.z0 + 0.2]}><planeGeometry args={[4.4, 1.32]} /><meshBasicMaterial ref={mat} map={tex} transparent toneMapped={false} depthWrite={false} /></mesh>;
}


/** City beyond the glass wall: Kenney city-kit towers (CC0) in two hazy rows, lit by the same sun. Loaded lazily after the first frame. */
const CITY = ['skyscraper_a', 'skyscraper_b', 'skyscraper_c', 'building_a', 'building_b', 'building_c', 'building_d', 'building_e', 'building_f', 'building_g', 'building_h'];
function Skyline() {
  const files = useMemo(() => CITY.map((n) => asset(`city/${n}.glb`)), []);
  const gl = useGLTF(files) as unknown as { scene: THREE.Group }[];
  const items = useMemo(() => {
    let seed = 11; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const out: { g: THREE.Group; p: V3; s: V3; ry: number }[] = [];
    for (let row = 0; row < 3; row++) for (let i = 0; i < 26; i++) {
      const k = Math.floor(r() * CITY.length); const tall = k < 3; const s = (tall ? 14 + r() * 8 : 9 + r() * 6) * (1 + row * 0.15);
      const base = gl[k].scene.clone(true); base.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = false; m.receiveShadow = false; const mm = (m.material as THREE.MeshStandardMaterial).clone(); mm.emissiveMap = mm.map; mm.emissive = new THREE.Color('#c4d2ee'); mm.emissiveIntensity = 0.85; mm.roughness = 0.5; m.material = mm; } });
      out.push({ g: base, p: [-90 + i * 7.4 + r() * 3, 0, -70 - row * 26 - r() * 10], s: [s, s * (tall ? 1 + r() * 0.9 : 1 + r() * 0.3), s], ry: Math.floor(r() * 4) * (Math.PI / 2) });
    }
    return out;
  }, [gl]);
  return <group position={[0, -1.4, 0]}>{items.map((it, i) => <primitive key={i} object={it.g} position={it.p} scale={it.s} rotation={[0, it.ry, 0]} />)}</group>;
}



/** Furniture, lounge, meeting area and plants from the CC0 Kenney Furniture Kit. */
/** Khronos sample model (metres, PBR). Optional decorative sub-meshes can be hidden by name. */
function Khr({ name, p, rotY = 0, s = 1, hide, tint }: { name: string; p: V3; rotY?: number; s?: number; hide?: RegExp; tint?: string }) {
  const { scene } = useGLTF(KHR(name)) as unknown as { scene: THREE.Group };
  const obj = useMemo(() => { const o = scene.clone(true); o.traverse((x) => { const m = x as THREE.Mesh; if (hide && hide.test(x.name)) x.visible = false; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; if (tint) { const mm = (m.material as THREE.MeshStandardMaterial).clone(); mm.map = null; mm.color.set(tint); m.material = mm; } } }); return o; }, [scene, hide, tint]);
  return <primitive object={obj} position={p} rotation={[0, rotY, 0]} scale={s} />;
}
const NO_FIREFLIES = /firefly/i;
function Plant({ p, s = 1, rotY = 0 }: { p: V3; s?: number; rotY?: number }) { return <Khr name="DiffuseTransmissionPlant" p={p} s={s} rotY={rotY} hide={NO_FIREFLIES} />; }

/** Lounge, meeting area, shelving and plants: real-scale furniture (see furniture.tsx) plus CC0/CC-BY Khronos models. */
function Furniture() {
  const sofaZ = LOUNGE_SOFA.z; const rug = MEETING_RUG;
  const plants: [number, number, number, number][] = [[-4.5, -3.4, 1.4, 0], [-4.5, 7.6, 1.6, 1], [1.0, -3.5, 1.3, 2], [9.4, -3.4, 1.5, 3], [9.4, 2.6, 1.3, 4], [9.4, 8.3, 1.6, 5], [2.1, 8.6, 1.2, 2], [-2.6, 2.6, 1.1, 3], [5.9, -3.5, 1.2, 4]];
  return (
    <>
      {/* media wall: shelving either side of the presentation display */}
      <Shelving p={[W.x0 + 0.2, 0, 3.2]} rotY={Math.PI / 2} w={1.9} h={2.3} seed={2} />
      <Shelving p={[W.x0 + 0.2, 0, -2.2]} rotY={Math.PI / 2} w={1.9} h={2.3} seed={5} />
      {/* lounge */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-3.0, 0.008, sofaZ]} receiveShadow><circleGeometry args={[1.7, 64]} /><meshStandardMaterial map={(_rug ??= rugTexFn('#add3e5', '#d6e8f1'))} roughness={1} /></mesh>
      <Khr name="GlamVelvetSofa" p={[LOUNGE_SOFA.x, 0, sofaZ]} rotY={Math.PI / 2} tint="#e07a52" />
      <RoundTable p={[-2.7, 0, sofaZ]} r={0.42} h={0.42} />
      <Khr name="SheenChair" p={[-1.7, 0, sofaZ - 0.9]} rotY={-Math.PI / 2 + 0.4} />
      <Khr name="SheenChair" p={[-1.7, 0, sofaZ + 0.9]} rotY={-Math.PI / 2 - 0.4} />
      <Planter p={[-4.4, 0, 6.6]} r={0.2} h={0.36} /><Plant p={[-4.4, 0.32, 6.6]} s={0.9} />
      {/* collaboration area: meeting table with task chairs */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[rug.cx, 0.008, rug.cz]} receiveShadow><planeGeometry args={[rug.w, rug.d]} /><meshStandardMaterial map={(_rug2 ??= rugTexFn('#e3c7de', '#efdfec'))} roughness={1} /></mesh>
      <MeetingTable p={[rug.cx, 0, rug.cz]} w={2.6} d={1.1} />
      {[[-0.9, -0.85, 0], [0.9, -0.85, 0], [-0.9, 0.85, Math.PI], [0.9, 0.85, Math.PI], [-1.75, 0, Math.PI / 2], [1.75, 0, -Math.PI / 2]].map(([x, z, r], i) => <OfficeChair key={i} p={[rug.cx + x, 0, rug.cz + z]} rotY={r} />)}
      {plants.map(([x, z, s, r], i) => <group key={i}><Planter p={[x, 0, z]} r={0.24} h={0.42} /><Plant p={[x, 0.38, z]} s={s * 0.9} rotY={r} /></group>)}
    </>
  );
}

export function Lights({ quality }: { quality: 'high' | 'low' }) {
  return (
    <>
      <ambientLight intensity={0.9} color="#f2eee8" />
      <hemisphereLight args={['#ffffff', '#d4d4d0', 1.5]} />
      {/* warm low sun through the glass wall (key, casts soft shadows) */}
      <directionalLight position={[9, 11, -16]} intensity={2.6} color="#fff6e8" castShadow={quality === 'high'} shadow-mapSize={[2048, 2048]} shadow-camera-left={-13} shadow-camera-right={13} shadow-camera-top={13} shadow-camera-bottom={-13} shadow-camera-near={1} shadow-camera-far={60} shadow-bias={-0.0004} shadow-normalBias={0.03} shadow-radius={6} />
      {/* cool sky fill from the open side + soft front fill so faces read */}
      <directionalLight position={[-8, 9, 14]} intensity={1.1} color="#cfdcff" />
      <directionalLight position={[6, 12, 16]} intensity={0.9} color="#fff4e6" />
      {/* warm interior pools */}
      <pointLight position={[-3.2, 2.5, sofaLightZ]} intensity={6} distance={6} color="#ffb067" />
      <pointLight position={[3.4, 2.6, -2.3]} intensity={8} distance={7} color="#ffd3a0" />
      <pointLight position={[2.0, 2.8, 2.8]} intensity={8} distance={8} color="#ffd9b0" />
      <pointLight position={[7.2, 2.8, 2.8]} intensity={8} distance={8} color="#ffd9b0" />
      <pointLight position={[5.6, 2.6, 7.8]} intensity={6} distance={7} color="#ffd2a0" />
    </>
  );
}
const sofaLightZ = LOUNGE_SOFA.z;

/** Offline image-based lighting: warm window panels + cool fill give glass and floor believable reflections. */
function EnvLight() {
  return (
    <Environment resolution={256} frames={1} background={false}>
      <Lightformer form="rect" intensity={3.2} color="#ffffff" position={[0, 4, -9]} scale={[22, 6, 1]} />
      <Lightformer form="rect" intensity={1.6} color="#fff4e6" position={[-9, 3, 2]} rotation-y={Math.PI / 2} scale={[10, 5, 1]} />
      <Lightformer form="rect" intensity={1.2} color="#ffffff" position={[0, 9, 0]} rotation-x={Math.PI / 2} scale={[20, 12, 1]} />
      <Lightformer form="rect" intensity={0.9} color="#ffd9b0" position={[10, 3, 6]} rotation-y={-Math.PI / 2} scale={[10, 5, 1]} />
    </Environment>
  );
}

export function Environment3D({ quality = 'high' }: { quality?: 'high' | 'low' }) {
  const [cityReady, setCityReady] = useReady(600);
  return (
    <>
      <fogExp2 attach="fog" args={['#f0f0ec', 0.0045]} />
      <EnvLight />
      <Floor reflective={quality === 'high'} /><Perimeter /><LeftWall /><MissionTV /><TaskBoard /><CorkBoard /><NeonSign />
      <Suspense fallback={null}><Furniture /></Suspense>
      <StudioZones />
      <Suspense fallback={null}>{cityReady && <Skyline />}</Suspense>
    </>
  );
}
import { useState } from 'react';
/** Defer non-essential assets until the scene has rendered (lazy-load). */
function useReady(ms: number): [boolean, () => void] { const [r, set] = useState(false); useEffect(() => { const t = setTimeout(() => set(true), ms); return () => clearTimeout(t); }, [ms]); return [r, () => set(true)]; }
