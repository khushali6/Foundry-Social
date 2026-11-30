import { Suspense, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Environment, Lightformer, MeshReflectorMaterial } from '@react-three/drei';
import * as THREE from 'three';
import { FLOOR, LOUNGE_SOFA, MEETING_RUG, TV_UNIT } from '@foundry/shared';
import { useStore } from '../store';
import { canvasTexture, floorTexture, neonTexture, panelTexture, redraw, redrawNeon, wrapText } from './materials';
import { FURN, Prop, SC, asset } from './models';
import { useGLTF } from '@react-three/drei';

const M = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
type V3 = [number, number, number];
function Box({ p, s, m, r = [0, 0, 0], shadow = true }: { p: V3; s: V3; m: THREE.Material; r?: V3; shadow?: boolean }) { return <mesh position={p} rotation={r} material={m} castShadow={shadow} receiveShadow><boxGeometry args={s} /></mesh>; }
const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe4ff', transparent: true, opacity: 0.08, roughness: 0.04, metalness: 0, side: THREE.DoubleSide, depthWrite: false, envMapIntensity: 1.6 });
const frameMat = M('#202b3d', { metalness: 0.7, roughness: 0.35 });
const dark = M('#1c2536');
const W = { x0: FLOOR.minX, x1: FLOOR.maxX, z0: FLOOR.minZ, z1: FLOOR.maxZ }; const CX = (W.x0 + W.x1) / 2; const CZ = (W.z0 + W.z1) / 2; const LX = W.x1 - W.x0; const LZ = W.z1 - W.z0;
const WALL_H = 4.6;
const neonM = (c: string, i = 1) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i), toneMapped: false });
function Strip({ p, s, c, i = 1.4 }: { p: V3; s: V3; c: string; i?: number }) { const m = useMemo(() => neonM(c, i), [c, i]); return c === '#ffe2b8' ? <mesh position={p} material={m}><boxGeometry args={s} /></mesh> : null; }
const CYAN = '#4fd8e8'; const VIOLET = '#ffb36b';

/** Polished stone floor with real planar reflections (high quality) or a plain PBR floor (light mode). */
function Floor({ reflective }: { reflective: boolean }) {
  const tex = useMemo(() => floorTexture(LX / 3, LZ / 3), []);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[CX, 0, CZ]} receiveShadow>
        <planeGeometry args={[LX, LZ]} />
        {reflective
          ? <MeshReflectorMaterial map={tex} color="#c9cfdc" resolution={512} blur={[260, 80]} mixBlur={1} mixStrength={0.4} mirror={0.25} roughness={0.55} metalness={0.1} depthScale={0.4} minDepthThreshold={0.6} maxDepthThreshold={1.4} />
          : <meshStandardMaterial map={tex} roughness={0.45} metalness={0.1} color="#c9cfdc" />}
      </mesh>
      <Box p={[CX, -0.25, CZ]} s={[LX + 0.4, 0.5, LZ + 0.4]} m={M('#1b2538')} shadow={false} />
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
        <Box p={[0, 0.45, 0]} s={[LX, 0.9, 0.3]} m={M('#26324a', { roughness: 0.5, metalness: 0.3 })} />
        <Strip p={[0, 0.93, 0.1]} s={[LX, 0.03, 0.03]} c={CYAN} i={1.2} />
        <mesh position={[0, 0.9 + (WALL_H - 0.9) / 2, 0]} material={glass}><planeGeometry args={[LX, WALL_H - 0.9]} /></mesh>
        {posts.map((x) => <Box key={x} p={[x - CX, WALL_H / 2, 0]} s={[0.14, WALL_H, 0.2]} m={frameMat} shadow={false} />)}
        <Box p={[0, WALL_H, 0]} s={[LX, 0.16, 0.26]} m={frameMat} shadow={false} /><Strip p={[0, WALL_H - 0.1, 0.1]} s={[LX, 0.03, 0.03]} c={VIOLET} i={1.1} />
      </group>
      <group position={[W.x1, 0, CZ]}>
        <mesh position={[0, 0.8, 0]} material={glass}><boxGeometry args={[0.04, 1.2, LZ]} /></mesh><Box p={[0, 1.4, 0]} s={[0.1, 0.07, LZ]} m={frameMat} /><Box p={[0, 0.1, 0]} s={[0.26, 0.2, LZ]} m={M('#0f1126')} />
        {rails(LZ).map((z) => <Box key={z} p={[0, 0.7, z]} s={[0.1, 1.4, 0.1]} m={frameMat} />)}<Strip p={[0, 1.45, 0]} s={[0.03, 0.025, LZ]} c={CYAN} i={1} />
      </group>
      <group position={[CX, 0, W.z1]}>
        <mesh position={[0, 0.8, 0]} material={glass}><boxGeometry args={[LX, 1.2, 0.04]} /></mesh><Box p={[0, 1.4, 0]} s={[LX, 0.07, 0.1]} m={frameMat} /><Box p={[0, 0.1, 0]} s={[LX, 0.2, 0.26]} m={M('#0f1126')} />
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
      <Box p={[-0.12, WALL_H / 2, 0]} s={[0.26, WALL_H, LZ]} m={M('#0b0c1d')} shadow={false} />
      <Box p={[0.1, WALL_H, 0]} s={[0.4, 0.16, LZ]} m={frameMat} shadow={false} />
      <Strip p={[0.2, WALL_H - 0.12, 0]} s={[0.03, 0.04, LZ]} c={VIOLET} i={1.2} /><Strip p={[0.08, 0.3, 0]} s={[0.04, 0.03, LZ]} c={CYAN} i={1.1} />
      {strips.map((z) => <group key={z} position={[0.06, 2.3, z - CZ]}><Strip p={[0, 0, 0]} s={[0.03, 3.0, 0.05]} c={z < 4 ? VIOLET : CYAN} i={0.9} /><pointLight position={[0.9, 0, 0]} intensity={4} distance={5} color={z < 4 ? VIOLET : CYAN} /></group>)}
      {[[-1.1 - CZ + 0, 3.6], [4.4 - CZ + 0, 3.2]].map(([z, y], i) => <group key={i} position={[0.07, y as number, z as number]}><Box p={[0, 0, 0]} s={[0.05, 0.7, 1.1]} m={M('#0c0d20')} shadow={false} /><mesh position={[0.03, 0, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[1.0, 0.6]} /><meshBasicMaterial color={i ? CYAN : VIOLET} toneMapped={false} transparent opacity={0.32} /></mesh></group>)}
    </group>
  );
}

/** Presentation screen on the media wall: live current-mission board from backend state (nothing decorative). */
function MissionTV() {
  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const st = useStore.getState(); const list = Object.values(st.workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const wf = list.find((x) => ['planning', 'running', 'paused', 'needs_attention'].includes(x.status)) ?? list[0];
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#2b1768'); g.addColorStop(0.55, '#5b3b9e'); g.addColorStop(1, '#e8795a'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8,6,30,.72)'; ctx.fillRect(28, 28, w - 56, h - 56);
    ctx.fillStyle = '#c4b5fd'; ctx.font = '700 30px ui-monospace, monospace'; ctx.fillText('CURRENT MISSION', 56, 84);
    if (!wf) { ctx.fillStyle = '#fff'; ctx.font = '700 46px ui-monospace, monospace'; ctx.fillText('No active mission', 56, 170); ctx.fillStyle = '#9aa0d0'; ctx.font = '500 28px ui-monospace, monospace'; ctx.fillText('Give your team an objective.', 56, 220); return; }
    ctx.fillStyle = '#fff'; ctx.font = '700 44px ui-monospace, monospace'; wrapText(ctx, wf.title, 56, 150, w - 112, 52, 2);
    const color = wf.status === 'completed' ? '#34d399' : wf.status === 'failed' ? '#f87171' : wf.status === 'needs_attention' ? '#fbbf24' : '#a78bfa';
    ctx.fillStyle = color; ctx.font = '700 28px ui-monospace, monospace'; ctx.fillText(wf.status.replace('_', ' ').toUpperCase(), 56, 300);
    ctx.fillStyle = '#1b2147'; ctx.fillRect(56, 330, w - 112, 28); ctx.fillStyle = color; ctx.fillRect(56, 330, (w - 112) * wf.progress, 28);
    ctx.fillStyle = '#fff'; ctx.font = '700 34px ui-monospace, monospace'; ctx.textAlign = 'right'; ctx.fillText(`${Math.round(wf.progress * 100)}%`, w - 56, 300); ctx.textAlign = 'left';
    const done = wf.tasks.filter((t) => t.status === 'done').length; ctx.font = '500 26px ui-monospace, monospace'; ctx.fillStyle = '#9aa0d0'; ctx.fillText(`${done}/${wf.tasks.length} tasks done · ${wf.tokensUsed.toLocaleString()} tokens`, 56, 410);
  };
  const tex = useMemo(() => canvasTexture(768, 440, draw), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let t: ReturnType<typeof setTimeout> | null = null; const unsub = useStore.subscribe((s, p) => { if (s.workflows !== p.workflows && !t) t = setTimeout(() => { t = null; redraw(tex, draw); }, 300); }); return () => { unsub(); if (t) clearTimeout(t); }; }, [tex]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={[W.x0 + 0.6, 0, TV_UNIT.z]} rotation={[0, Math.PI / 2, 0]}>
      <Prop file={FURN('cabinetTelevisionDoors')} s={3.3} />
      <Prop file={FURN('televisionModern')} s={3.3} pos={[0, 1.02, 0]}>
        <mesh position={[0, 0.2, 0.066]}><planeGeometry args={[0.6, 0.34]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      </Prop>
      <pointLight position={[0, 1.8, 1.6]} intensity={9} distance={7} color="#9cc4ff" />
    </group>
  );
}

function TaskBoard() {
  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const st = useStore.getState(); const list = Object.values(st.workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const wf = list.find((x) => ['planning', 'running', 'paused', 'needs_attention'].includes(x.status)) ?? list[0];
    ctx.fillStyle = '#eef0fb'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#2a2750'; ctx.font = '700 26px system-ui'; ctx.fillText('TASK BOARD', 24, 44);
    if (!wf) { ctx.fillStyle = '#8b8fb8'; ctx.font = '500 22px system-ui'; ctx.fillText('Nothing planned yet', 24, 90); return; }
    wf.tasks.slice(0, 9).forEach((t, i) => { const y = 84 + i * 36; ctx.fillStyle = t.status === 'done' ? '#16a34a' : t.status === 'running' ? '#7c3aed' : t.status === 'failed' ? '#dc2626' : t.status === 'waiting_approval' ? '#d97706' : '#94a3b8'; ctx.beginPath(); ctx.arc(34, y - 7, 8, 0, 7); ctx.fill(); ctx.fillStyle = '#1e1b4b'; ctx.font = '500 20px system-ui'; ctx.fillText(`${st.agents[t.agentId]?.name ?? '?'} · ${t.title.length > 30 ? `${t.title.slice(0, 29)}…` : t.title}`, 54, y); });
  };
  const tex = useMemo(() => canvasTexture(640, 420, draw), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let t: ReturnType<typeof setTimeout> | null = null; const unsub = useStore.subscribe((s, p) => { if (s.workflows !== p.workflows && !t) t = setTimeout(() => { t = null; redraw(tex, draw); }, 300); }); return () => { unsub(); if (t) clearTimeout(t); }; }, [tex]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={[6.0, 2.05, W.z0 + 0.22]}>
      <Box p={[0, 0, -0.02]} s={[3.0, 1.9, 0.08]} m={M('#b8bbd8', { metalness: 0.4 })} shadow={false} />
      <mesh position={[0, 0, 0.03]}><planeGeometry args={[2.88, 1.78]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
    </group>
  );
}

function CorkBoard() {
  const notes = [['#fde047', -0.5, 0.3], ['#fb7185', 0.0, 0.5], ['#67e8f9', 0.45, 0.1], ['#a7f3d0', -0.2, -0.3], ['#fdba74', 0.4, -0.35]] as const;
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
  useEffect(() => { let live = true; void document.fonts?.load('400 120px "Instrument Serif"').then(() => { if (live) redrawNeon(tex); }); return () => { live = false; }; }, [tex]);
  useFrame((s) => { if (mat.current) mat.current.opacity = 0.94 + Math.sin(s.clock.elapsedTime * 2.2) * 0.05; });
  return <mesh position={[3.0, 3.4, W.z0 - 0.4]}><planeGeometry args={[6.2, 1.86]} /><meshBasicMaterial ref={mat} map={tex} transparent toneMapped={false} depthWrite={false} /></mesh>;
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
function Furniture() {
  const sofaZ = LOUNGE_SOFA.z; const rug = MEETING_RUG;
  const plants: [number, number, number][] = [[-4.4, -3.3, 2.7], [-4.4, 8.3, 3.1], [0.6, -3.5, 2.9], [9.3, -3.4, 3.2], [9.3, 1.3, 2.8], [9.3, 8.2, 3.2], [5.0, 8.4, 2.9], [0.6, 8.4, 3.0], [-2.3, 2.1, 2.5], [-1.0, -3.4, 2.6], [9.4, 3.2, 3.0], [-3.2, 8.5, 2.6]];
  return (
    <>
      {/* media wall: bookcases either side of the presentation screen */}
      <Prop file={FURN('bookcaseClosedWide')} s={2.3} pos={[W.x0 + 0.35, 0, 2.7]} rot={Math.PI / 2} />
      <Prop file={FURN('bookcaseOpen')} s={3.0} pos={[W.x0 + 0.4, 0, -3.1]} rot={Math.PI / 2} />
      <Prop file={FURN('books')} s={3.2} pos={[W.x0 + 0.4, 0.62 * 3.0 + 0.02, -3.1]} rot={Math.PI / 2} />
      <Prop file={FURN('speaker')} s={2.6} pos={[W.x0 + 0.5, 0, -1.9]} rot={Math.PI / 2} />
      <Prop file={FURN('speaker')} s={2.6} pos={[W.x0 + 0.5, 0, 1.9]} rot={Math.PI / 2} />
      {/* lounge */}
      <Prop file={FURN('rugRound')} s={4.2} pos={[-2.9, 0.012, sofaZ]} />
      <Prop file={FURN('loungeSofa')} s={3.0} pos={[LOUNGE_SOFA.x - 0.1, 0, sofaZ]} rot={Math.PI / 2} />
      <Prop file={FURN('tableCoffee')} s={2.6} pos={[-2.5, 0, sofaZ]} rot={Math.PI / 2} />
      <Prop file={FURN('loungeChairRelax')} s={2.6} pos={[-2.2, 0, sofaZ - 2.4]} rot={Math.PI / 2 + 0.5} />
      <Prop file={FURN('lampRoundFloor')} s={2.5} pos={[-4.3, 0, 7.4]} />
      {/* collaboration area: meeting table with chairs */}
      <Prop file={FURN('rugRectangle')} s={3.1} pos={[rug.cx, 0.012, rug.cz]} />
      <Prop file={FURN('table')} s={2.35} pos={[rug.cx - 0.97, 0, rug.cz]} />
      <Prop file={FURN('table')} s={2.35} pos={[rug.cx + 0.97, 0, rug.cz]} />
      {[[-1.5, -0.85, Math.PI], [0, -0.85, Math.PI], [1.5, -0.85, Math.PI], [-1.5, 0.85, 0], [0, 0.85, 0], [1.5, 0.85, 0]].map(([x, z, r], i) => <Prop key={i} file={FURN('chairDesk')} s={SC} pos={[rug.cx + x, 0, rug.cz + z]} rot={r} />)}
      <Prop file={FURN('lampSquareTable')} s={2.4} pos={[rug.cx, 0.77, rug.cz]} />
      {plants.map(([x, z, s], i) => <Prop key={i} file={FURN('pottedPlant')} s={s} pos={[x, 0, z]} rot={i * 1.7} />)}
    </>
  );
}

export function Lights({ quality }: { quality: 'high' | 'low' }) {
  return (
    <>
      <ambientLight intensity={0.8} color="#e6ecfa" />
      <hemisphereLight args={['#dbe9ff', '#7a5a46', 0.7]} />
      {/* cool natural light from the windows */}
      <directionalLight position={[10, 12, -18]} intensity={2.1} color="#ffc08a" castShadow={quality === 'high'} shadow-mapSize={[2048, 2048]} shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14} shadow-camera-near={1} shadow-camera-far={70} shadow-bias={-0.0004} shadow-radius={5} />
      <directionalLight position={[-6, 10, 22]} intensity={0.55} color="#bcd4ff" />
      {/* warm interior pools */}
      <pointLight position={[-3.2, 2.6, sofaLightZ]} intensity={14} distance={8} color="#ffb067" />
      <pointLight position={[4.6, 3.4, 4.6]} intensity={26} distance={11} color="#ffc98a" />
      <pointLight position={[8.0, 3.4, 4.6]} intensity={18} distance={9} color="#ffc98a" />
      <pointLight position={[0.5, 3.4, 1.2]} intensity={22} distance={10} color="#ffc98a" />
      <pointLight position={[5.0, 3.4, 0.6]} intensity={22} distance={10} color="#ffd3a0" />
    </>
  );
}
const sofaLightZ = LOUNGE_SOFA.z;

/** Offline image-based lighting: warm window panels + cool fill give glass and floor believable reflections. */
function EnvLight() {
  return (
    <Environment resolution={256} frames={1} background={false}>
      <Lightformer form="rect" intensity={3.2} color="#ffb77a" position={[0, 4, -9]} scale={[22, 6, 1]} />
      <Lightformer form="rect" intensity={1.6} color="#9cc4ff" position={[-9, 3, 2]} rotation-y={Math.PI / 2} scale={[10, 5, 1]} />
      <Lightformer form="rect" intensity={1.2} color="#ffffff" position={[0, 9, 0]} rotation-x={Math.PI / 2} scale={[20, 12, 1]} />
      <Lightformer form="rect" intensity={0.9} color="#ffd9b0" position={[10, 3, 6]} rotation-y={-Math.PI / 2} scale={[10, 5, 1]} />
    </Environment>
  );
}

export function Environment3D({ quality = 'high' }: { quality?: 'high' | 'low' }) {
  const [cityReady, setCityReady] = useReady(600);
  return (
    <>
      <fogExp2 attach="fog" args={['#e3c6b0', 0.0045]} />
      <EnvLight />
      <Floor reflective={quality === 'high'} /><Perimeter /><LeftWall /><MissionTV /><TaskBoard /><CorkBoard /><NeonSign />
      <Suspense fallback={null}><Furniture /></Suspense>
      <Suspense fallback={null}>{cityReady && <Skyline />}</Suspense>
    </>
  );
}
import { useState } from 'react';
/** Defer non-essential assets until the scene has rendered (lazy-load). */
function useReady(ms: number): [boolean, () => void] { const [r, set] = useState(false); useEffect(() => { const t = setTimeout(() => set(true), ms); return () => clearTimeout(t); }, [ms]); return [r, () => set(true)]; }
