import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { DESK_SLOTS, FLOOR, LOUNGE_SOFA, MEETING_RUG, TV_UNIT } from '@foundry/shared';
import { useStore } from '../store';
import { brickTexture, canvasTexture, neonTexture, plankTexture, rugTexture, redraw, skyTexture, vendingTexture, windowTexture, wrapText } from './materials';

const M = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
type V3 = [number, number, number];
function Box({ p, s, m, r = [0, 0, 0], shadow = true }: { p: V3; s: V3; m: THREE.Material; r?: V3; shadow?: boolean }) { return <mesh position={p} rotation={r} material={m} castShadow={shadow} receiveShadow><boxGeometry args={s} /></mesh>; }
const glass = new THREE.MeshPhysicalMaterial({ color: '#9cc8ff', transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
const frameMat = M('#15162a', { metalness: 0.5, roughness: 0.4 });
const dark = M('#1c1a2e');
const W = { x0: FLOOR.minX, x1: FLOOR.maxX, z0: FLOOR.minZ, z1: FLOOR.maxZ }; const CX = (W.x0 + W.x1) / 2; const CZ = (W.z0 + W.z1) / 2; const LX = W.x1 - W.x0; const LZ = W.z1 - W.z0;
const WALL_H = 4.6;

function Floor() {
  const tex = useMemo(() => plankTexture(LX / 2.4, LZ / 2.4), []);
  const rug = useMemo(() => rugTexture('#5b3f9a', '#8566d6'), []); const rug2 = useMemo(() => rugTexture('#4a3a86', '#6f5bc0'), []);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[CX, 0, CZ]} receiveShadow><planeGeometry args={[LX, LZ]} /><meshStandardMaterial map={tex} roughness={0.85} /></mesh>
      <Box p={[CX, -0.2, CZ]} s={[LX + 0.4, 0.4, LZ + 0.4]} m={M('#120f26')} shadow={false} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[MEETING_RUG.cx, 0.012, MEETING_RUG.cz]} receiveShadow><planeGeometry args={[MEETING_RUG.w, MEETING_RUG.d]} /><meshStandardMaterial map={rug} roughness={1} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.6, 0.012, 2.9]} receiveShadow><planeGeometry args={[4.4, 2.2]} /><meshStandardMaterial map={rug2} roughness={1} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[7.6, 0.012, 3.0]} receiveShadow><planeGeometry args={[3.8, 2.0]} /><meshStandardMaterial map={rug2} roughness={1} /></mesh>
    </>
  );
}

/** Glass curtain wall on z = minZ with the city beyond, plus railings on the two open edges. */
function Perimeter() {
  const posts = Array.from({ length: 7 }, (_, i) => W.x0 + (i * LX) / 6);
  const rails = (len: number) => Array.from({ length: Math.round(len / 2.5) + 1 }, (_, i) => -len / 2 + (i * len) / Math.round(len / 2.5));
  return (
    <>
      <group position={[CX, 0, W.z0]}>
        <Box p={[0, 0.45, 0]} s={[LX, 0.9, 0.3]} m={M('#1a1530')} />
        <Box p={[0, 0.95, 0]} s={[LX, 0.08, 0.38]} m={M('#3b2f66')} shadow={false} />
        <mesh position={[0, 0.9 + (WALL_H - 0.9) / 2, 0]} material={glass}><planeGeometry args={[LX, WALL_H - 0.9]} /></mesh>
        {posts.map((x) => <Box key={x} p={[x - CX, WALL_H / 2, 0]} s={[0.18, WALL_H, 0.22]} m={frameMat} shadow={false} />)}
        <Box p={[0, WALL_H, 0]} s={[LX, 0.2, 0.3]} m={frameMat} shadow={false} /><Box p={[0, 2.5, 0]} s={[LX, 0.07, 0.14]} m={frameMat} shadow={false} />
      </group>
      {/* right railing (x = maxX) and front railing (z = maxZ) */}
      <group position={[W.x1, 0, CZ]}>
        <mesh position={[0, 0.8, 0]} material={glass}><boxGeometry args={[0.04, 1.2, LZ]} /></mesh><Box p={[0, 1.35, 0]} s={[0.16, 0.12, LZ]} m={dark} /><Box p={[0, 0.12, 0]} s={[0.3, 0.24, LZ]} m={dark} />
        {rails(LZ).map((z) => <Box key={z} p={[0, 0.7, z]} s={[0.16, 1.4, 0.14]} m={frameMat} />)}
      </group>
      <group position={[CX, 0, W.z1]}>
        <mesh position={[0, 0.8, 0]} material={glass}><boxGeometry args={[LX, 1.2, 0.04]} /></mesh><Box p={[0, 1.35, 0]} s={[LX, 0.12, 0.16]} m={dark} /><Box p={[0, 0.12, 0]} s={[LX, 0.24, 0.3]} m={dark} />
        {rails(LX).map((x) => <Box key={x} p={[x, 0.7, 0]} s={[0.14, 1.4, 0.16]} m={frameMat} />)}
      </group>
    </>
  );
}

/** Brick wall on x = minX with warm window, ceiling light bars, frames. */
function LeftWall() {
  const tex = useMemo(() => brickTexture(LZ / 2.6, WALL_H / 2.6), []);
  const glow = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((s) => { if (glow.current) glow.current.opacity = 0.9 + Math.sin(s.clock.elapsedTime * 1.3) * 0.05; });
  return (
    <group position={[W.x0, 0, CZ]}>
      <mesh position={[0.02, WALL_H / 2, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow><planeGeometry args={[LZ, WALL_H]} /><meshStandardMaterial map={tex} roughness={0.95} /></mesh>
      <Box p={[-0.12, WALL_H / 2, 0]} s={[0.26, WALL_H, LZ]} m={M('#161226')} shadow={false} />
      <Box p={[0.1, WALL_H, 0]} s={[0.4, 0.2, LZ]} m={frameMat} shadow={false} /><Box p={[0.08, 0.14, 0]} s={[0.2, 0.28, LZ]} m={M('#0f0c1e')} shadow={false} />
      {/* warm window near the front corner */}
      <group position={[0.07, 2.1, 7.2 - CZ]}>
        <mesh rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[1.9, 1.9]} /><meshBasicMaterial ref={glow} color="#ffb454" toneMapped={false} transparent opacity={0.9} /></mesh>
        <Box p={[0.02, 0, 0]} s={[0.08, 2.0, 0.08]} m={frameMat} shadow={false} /><Box p={[0.02, 0, 0]} s={[0.08, 0.08, 2.0]} m={frameMat} shadow={false} />
        <Box p={[0.03, 0, 0]} s={[0.1, 2.0, 2.1]} m={M('#2a2038')} shadow={false} />
        <pointLight position={[1.2, 0.2, 0]} intensity={12} distance={7} color="#ff9a3c" />
      </group>
      {/* ceiling light bars */}
      {[-2.3, 2.6].map((z, i) => <group key={i} position={[0.35, 3.75, z - CZ + 0.2]}><Box p={[0, 0, 0]} s={[0.35, 0.12, 2.0]} m={M('#2a2438')} shadow={false} /><mesh position={[0.2, -0.04, 0]}><boxGeometry args={[0.08, 0.06, 1.8]} /><meshBasicMaterial color="#ffd9a0" toneMapped={false} /></mesh><pointLight position={[0.9, -0.3, 0]} intensity={10} distance={6.5} color="#ffb86b" /></group>)}
      {/* picture frames */}
      {[[-3.3 - CZ + 0, 2.1, 0.7, 0.9, '#a78bfa'], [4.1 - CZ + 0.0, 2.2, 0.6, 0.8, '#22d3ee']].map(([z, y, w, h, c], i) => <group key={i} position={[0.05, y as number, z as number]}><Box p={[0, 0, 0]} s={[0.06, h as number, w as number]} m={M('#2a1d33')} shadow={false} /><mesh position={[0.04, 0, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[(w as number) - 0.12, (h as number) - 0.12]} /><meshBasicMaterial color={c as string} toneMapped={false} opacity={0.75} transparent /></mesh></group>)}
    </group>
  );
}

function Skyline() {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const tex = useMemo(() => windowTexture(), []);
  const data = useMemo(() => {
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const out: { x: number; z: number; w: number; h: number; d: number }[] = [];
    for (let i = 0; i < 90; i++) { const row = Math.floor(i / 30); out.push({ x: -8 + (i % 30) * 1.7 + rnd() * 1.2, z: -9 - row * 11 - rnd() * 5, w: 1.8 + rnd() * 2.6, h: 5 + rnd() * (row === 0 ? 11 : 20), d: 2 + rnd() * 3 }); }
        return out;
  }, []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const col = new THREE.Color();
    data.forEach((b, i) => { m.compose(new THREE.Vector3(b.x, b.h / 2 - 2, b.z), q, new THREE.Vector3(b.w, b.h, b.d)); ref.current.setMatrixAt(i, m); ref.current.setColorAt(i, col.set(i % 5 === 0 ? '#3a2468' : i % 3 === 0 ? '#1f2552' : '#2a1d55')); });
    ref.current.instanceMatrix.needsUpdate = true; if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [data]);
  const lights = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((s) => { if (lights.current) lights.current.opacity = 0.65 + Math.sin(s.clock.elapsedTime * 1.2) * 0.15 + (Math.sin(s.clock.elapsedTime * 7.3) > 0.97 ? 0.2 : 0); });
  return (
    <group>
      <instancedMesh ref={ref} args={[undefined, undefined, data.length]}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.55} roughness={0.6} /></instancedMesh>
      {data.filter((_, i) => i % 6 === 0).map((b, i) => <mesh key={i} position={[b.x, b.h - 1.7, b.z + b.d / 2 + 0.1]}><sphereGeometry args={[0.25, 8, 8]} /><meshBasicMaterial ref={i === 0 ? lights : undefined} color="#ff3b5c" toneMapped={false} transparent /></mesh>)}
      {[[-2, 17, -26, '#ff4fd8', 4, 1.6], [24, 14, -22, '#22d3ee', 4.5, 1.8]].map(([x, y, z, c, w, h], i) => <mesh key={i} position={[x as number, y as number, z as number]}><planeGeometry args={[w as number, h as number]} /><meshBasicMaterial color={c as string} toneMapped={false} transparent opacity={0.8} /></mesh>)}
      <mesh position={[12, 52, -90]}><sphereGeometry args={[5, 24, 18]} /><meshBasicMaterial color="#e9e4ff" toneMapped={false} fog={false} /></mesh>
      <mesh position={[30, 30, -70]}><planeGeometry args={[220, 120]} /><meshBasicMaterial map={useMemo(() => skyTexture(), [])} fog={false} toneMapped={false} /></mesh>
    </group>
  );
}

function Helicopter() {
  const g = useRef<THREE.Group>(null!); const rotor = useRef<THREE.Mesh>(null!); const blink = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((s) => { const t = s.clock.elapsedTime * 0.12; g.current.position.set(16 + Math.sin(t) * 14, 15.5 + Math.sin(t * 2) * 0.8, -16 - Math.cos(t) * 3); g.current.rotation.y = Math.cos(t) > 0 ? Math.PI / 2 : -Math.PI / 2; rotor.current.rotation.y = s.clock.elapsedTime * 30; blink.current.opacity = Math.sin(s.clock.elapsedTime * 5) > 0 ? 1 : 0.1; });
  return (
    <group ref={g} scale={1.0}>
      <mesh><capsuleGeometry args={[0.45, 1.0, 4, 10]} /><meshStandardMaterial color="#222436" /></mesh>
      <mesh position={[0, 0.1, -1.4]}><boxGeometry args={[0.12, 0.12, 1.6]} /><meshStandardMaterial color="#222436" /></mesh>
      <mesh ref={rotor} position={[0, 0.6, 0]}><boxGeometry args={[4, 0.03, 0.18]} /><meshStandardMaterial color="#555a7a" /></mesh>
      <mesh position={[0, 0.2, 0.3]}><sphereGeometry args={[0.12, 8, 8]} /><meshBasicMaterial ref={blink} color="#ff3b3b" transparent toneMapped={false} /></mesh>
    </group>
  );
}

function Plant({ p, s = 1 }: { p: V3; s?: number }) {
  const g = useRef<THREE.Group>(null!); const ph = useMemo(() => Math.random() * 6, []);
  useFrame((st) => { g.current.rotation.z = Math.sin(st.clock.elapsedTime * 0.8 + ph) * 0.02; g.current.rotation.x = Math.cos(st.clock.elapsedTime * 0.6 + ph) * 0.015; });
  return (
    <group position={p} scale={s}>
      <mesh position={[0, 0.3, 0]} castShadow><cylinderGeometry args={[0.32, 0.24, 0.6, 14]} /><meshStandardMaterial color="#7c5a44" roughness={0.8} /></mesh>
      <group ref={g} position={[0, 0.6, 0]}>
        {Array.from({ length: 9 }).map((_, i) => { const a = (i / 9) * Math.PI * 2; const tilt = 0.35 + (i % 3) * 0.2; return <mesh key={i} position={[Math.cos(a) * 0.14, 0.45 + (i % 3) * 0.12, Math.sin(a) * 0.14]} rotation={[Math.sin(a) * tilt, 0, -Math.cos(a) * tilt]} castShadow><capsuleGeometry args={[0.07, 0.7 + (i % 3) * 0.2, 4, 8]} /><meshStandardMaterial color={i % 2 ? '#2f8f5b' : '#3fae6a'} roughness={0.6} /></mesh>; })}
      </group>
    </group>
  );
}

function Cat({ p, r = 0 }: { p: V3; r?: number }) {
  const tail = useRef<THREE.Mesh>(null!); const body = useRef<THREE.Group>(null!);
  useFrame((s) => { tail.current.rotation.z = Math.sin(s.clock.elapsedTime * 1.6) * 0.5; body.current.scale.y = 1 + Math.sin(s.clock.elapsedTime * 1.8) * 0.03; });
  return (
    <group position={p} rotation={[0, r, 0]}>
      <group ref={body}>
        <mesh position={[0, 0.14, 0]} scale={[1.4, 0.8, 1]}><sphereGeometry args={[0.2, 14, 12]} /><meshStandardMaterial color="#e08a3c" roughness={0.9} /></mesh>
        <mesh position={[0.26, 0.17, 0]}><sphereGeometry args={[0.13, 12, 10]} /><meshStandardMaterial color="#e08a3c" roughness={0.9} /></mesh>
        <mesh position={[0.3, 0.3, 0.07]} rotation={[0, 0, 0.2]}><coneGeometry args={[0.04, 0.09, 4]} /><meshStandardMaterial color="#e08a3c" /></mesh>
        <mesh position={[0.3, 0.3, -0.07]} rotation={[0, 0, 0.2]}><coneGeometry args={[0.04, 0.09, 4]} /><meshStandardMaterial color="#e08a3c" /></mesh>
        <mesh position={[0.1, 0.1, 0]} scale={[0.9, 0.5, 1.05]}><sphereGeometry args={[0.16, 10, 8]} /><meshStandardMaterial color="#fff4e6" /></mesh>
      </group>
      <mesh ref={tail} position={[-0.3, 0.16, 0]}><capsuleGeometry args={[0.035, 0.28, 4, 8]} /><meshStandardMaterial color="#c9732c" /></mesh>
    </group>
  );
}

function Bookshelf({ p }: { p: V3 }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(); const c = new THREE.Color(); let i = 0; const cols = ['#a78bfa', '#22d3ee', '#f472b6', '#facc15', '#34d399', '#fb923c', '#60a5fa'];
    for (let row = 0; row < 4; row++) for (let k = 0; k < 14; k++) { const h = 0.3 + ((k * 7 + row * 3) % 5) * 0.04; m.makeScale(0.07, h, 0.3).setPosition(-1.1 + k * 0.165, 0.45 + row * 0.55 + h / 2, 0); ref.current.setMatrixAt(i, m); ref.current.setColorAt(i, c.set(cols[(k + row * 2) % cols.length])); i++; }
    ref.current.instanceMatrix.needsUpdate = true; ref.current.instanceColor!.needsUpdate = true;
  }, []);
  return (
    <group position={p} rotation={[0, Math.PI / 2, 0]} scale={[0.55, 0.9, 1]}>
      <Box p={[0, 1.2, -0.05]} s={[2.5, 2.4, 0.08]} m={M('#2a2038')} /><Box p={[-1.25, 1.2, 0.1]} s={[0.06, 2.4, 0.4]} m={M('#3a2c4f')} /><Box p={[1.25, 1.2, 0.1]} s={[0.06, 2.4, 0.4]} m={M('#3a2c4f')} />
      {[0.2, 0.75, 1.3, 1.85, 2.4].map((y) => <Box key={y} p={[0, y, 0.1]} s={[2.5, 0.05, 0.4]} m={M('#3a2c4f')} shadow={false} />)}
      <instancedMesh ref={ref} args={[undefined, undefined, 56]} position={[0, 0, 0.1]}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial roughness={0.7} /></instancedMesh>
    </group>
  );
}


function Crates() {
  const crate = M('#b08a3e', { roughness: 0.8 }); const band = M('#4a3a1c'); const olive = M('#6b6a3a');
  const unit = (x: number, y: number, z: number, s: number, m: THREE.Material, r = 0) => <group position={[x, y + s / 2, z]} rotation={[0, r, 0]}><Box p={[0, 0, 0]} s={[s, s, s]} m={m} /><Box p={[0, 0, 0]} s={[s + 0.02, 0.12, s + 0.02]} m={band} shadow={false} /><Box p={[0, 0, 0]} s={[0.12, s + 0.02, s + 0.02]} m={band} shadow={false} /></group>;
  return (
    <group position={[9.05, 0, 5.6]}>
      {unit(0, 0, 0, 1.2, crate, 0.05)}{unit(-0.05, 0, 1.4, 1.1, olive, -0.1)}{unit(0.05, 1.2, 0.5, 0.9, olive, 0.1)}{unit(-0.5, 1.1, 1.5, 0.7, crate)}
      <mesh position={[0, 1.65, 0.55]} castShadow><sphereGeometry args={[0.36, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62]} /><meshStandardMaterial color="#6b6f9e" roughness={0.5} metalness={0.25} /></mesh>
      <mesh position={[0, 1.62, 0.9]} rotation={[0.2, 0, 0]}><boxGeometry args={[0.3, 0.12, 0.04]} /><meshStandardMaterial color="#c0392b" roughness={0.5} /></mesh>
      <Plush p={[-0.2, 1.5, 1.4]} />
    </group>
  );
}
function Plush({ p }: { p: V3 }) {
  const g = useRef<THREE.Group>(null!);
  useFrame((s) => { g.current.position.y = p[1] + Math.abs(Math.sin(s.clock.elapsedTime * 1.4)) * 0.03; });
  const fur = M('#f3dcc0', { roughness: 1 });
  return (
    <group ref={g} position={p} rotation={[0, 0.6, 0]}>
      <mesh position={[0, 0.2, 0]} material={fur}><sphereGeometry args={[0.24, 12, 10]} /></mesh>
      <mesh position={[0, 0.5, 0.02]} material={fur}><sphereGeometry args={[0.22, 12, 10]} /></mesh>
      <mesh position={[-0.15, 0.7, 0]} material={fur}><sphereGeometry args={[0.08, 8, 8]} /></mesh><mesh position={[0.15, 0.7, 0]} material={fur}><sphereGeometry args={[0.08, 8, 8]} /></mesh>
      <mesh position={[-0.08, 0.52, 0.2]}><sphereGeometry args={[0.03, 6, 6]} /><meshBasicMaterial color="#1c1430" /></mesh><mesh position={[0.08, 0.52, 0.2]}><sphereGeometry args={[0.03, 6, 6]} /><meshBasicMaterial color="#1c1430" /></mesh>
    </group>
  );
}

/** Wall TV above the media unit: live current-mission board from backend state (nothing decorative). */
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
    <group position={[W.x0, 0, TV_UNIT.z]}>
      <Box p={[0.45, 0.32, 0]} s={[0.8, 0.64, TV_UNIT.length]} m={M('#4a3022')} />
      <Box p={[0.45, 0.66, 0]} s={[0.84, 0.05, TV_UNIT.length + 0.1]} m={M('#2a1d16')} shadow={false} />
      {[-1.1, 0, 1.1].map((z) => <Box key={z} p={[0.88, 0.32, z]} s={[0.04, 0.5, 0.95]} m={M('#352418')} shadow={false} />)}
      <group position={[0.12, 2.15, 0]} rotation={[0, Math.PI / 2, 0]}>
        <Box p={[0, 0, -0.03]} s={[3.2, 1.9, 0.1]} m={M('#0b0b16', { metalness: 0.5 })} shadow={false} />
        <mesh position={[0, 0, 0.03]}><planeGeometry args={[3.06, 1.76]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
        <pointLight position={[0, -0.2, 1.4]} intensity={14} distance={7} color="#9d8cff" />
      </group>
    </group>
  );
}

function Vending() {
  const tex = useMemo(() => vendingTexture(), []);
  return (
    <group position={[W.x0 + 0.42, 0, -3.1]}>
      <Box p={[0, 1.05, 0]} s={[0.8, 2.1, 1.05]} m={M('#2a2540', { metalness: 0.3 })} />
      <mesh position={[0.41, 1.15, -0.05]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[0.78, 1.6]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      <mesh position={[0.41, 1.15, 0.45]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[0.1, 1.5]} /><meshBasicMaterial color="#ff6a3d" toneMapped={false} /></mesh>
      <pointLight position={[1.2, 1.3, 0]} intensity={8} distance={5} color="#7dd3fc" />
    </group>
  );
}
function Sofa() {
  const { x, z, depth, length } = LOUNGE_SOFA; const body = M('#3f4a86', { roughness: 0.95 }); const cush = M('#5663b0', { roughness: 0.95 }); const pillow = M('#f472b6');
  return (
    <group position={[x, 0, z]}>
      <Box p={[0, 0.28, 0]} s={[depth, 0.56, length]} m={body} /><Box p={[-depth / 2 + 0.14, 0.85, 0]} s={[0.28, 0.9, length]} m={body} />
      <Box p={[0, 0.5, -length / 2 + 0.15]} s={[depth, 0.9, 0.3]} m={body} /><Box p={[0, 0.5, length / 2 - 0.15]} s={[depth, 0.9, 0.3]} m={body} />
      {[-0.9, 0, 0.9].map((o) => <Box key={o} p={[0.05, 0.62, o]} s={[depth - 0.4, 0.16, 0.8]} m={cush} shadow={false} />)}
      <Box p={[-0.2, 0.9, 0.95]} s={[0.18, 0.4, 0.4]} m={pillow} shadow={false} />
      <Cat p={[0.0, 0.7, -0.55]} r={Math.PI / 2 + 0.4} />
    </group>
  );
}
function Lantern() {
  return (
    <group position={[-4.2, 0, 8.3]}>
      <Box p={[0, 0.9, 0]} s={[0.8, 1.8, 0.8]} m={M('#25203a')} />
      <mesh position={[0.41, 1.0, 0]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[0.42, 0.7]} /><meshBasicMaterial color="#ffc062" toneMapped={false} /></mesh>
      <mesh position={[0, 0.95, 0.41]}><planeGeometry args={[0.42, 0.7]} /><meshBasicMaterial color="#ffc062" toneMapped={false} /></mesh>
      <Box p={[0, 1.95, 0]} s={[0.55, 0.3, 0.55]} m={M('#0f0c1e')} /><pointLight position={[0.6, 1.2, 0.6]} intensity={9} distance={5} color="#ffb454" />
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
  useFrame((s) => { if (mat.current) mat.current.opacity = 0.92 + Math.sin(s.clock.elapsedTime * 2.2) * 0.06; });
  return <mesh position={[6.0, 3.4, W.z0 - 0.35]}><planeGeometry args={[5.6, 2.1]} /><meshBasicMaterial ref={mat} map={tex} transparent toneMapped={false} depthWrite={false} /></mesh>;
}

export function Lights({ quality }: { quality: 'high' | 'low' }) {
  return (
    <>
      <ambientLight intensity={0.78} color="#8f84ff" />
      <hemisphereLight args={['#a79bff', '#6a4630', 0.6]} />
      <directionalLight position={[9, 17, 11]} intensity={1.7} color="#ffd2a8" castShadow={quality === 'high'} shadow-mapSize={[2048, 2048]} shadow-camera-left={-14} shadow-camera-right={14} shadow-camera-top={14} shadow-camera-bottom={-14} shadow-camera-near={1} shadow-camera-far={60} shadow-bias={-0.0006} />
      <pointLight position={[5, 3.5, 2]} intensity={26} distance={14} color="#ff9a5c" />
      <pointLight position={[2, 3.5, 7]} intensity={18} distance={12} color="#ff7ad9" />
    </>
  );
}

export function Environment3D() {
  const plants: [number, number, number, number][] = [[-4.3, -2.2, 0, 1.0], [-4.3, 8.2, 0, 1.2], [3.7, -3.4, 0, 1.1], [9.3, -3.3, 0, 1.2], [9.3, 1.2, 0, 1.0], [5.3, 8.2, 0, 1.1], [0.6, 8.3, 0, 1.0], [-2.4, 2.3, 0, 0.8]];
  return (
    <>
      <Floor /><Perimeter /><LeftWall /><Skyline /><Helicopter /><MissionTV /><Vending /><Sofa /><Lantern /><TaskBoard /><CorkBoard /><NeonSign /><Crates />
      <Bookshelf p={[W.x0 + 0.3, 0, 2.55]} />
      {plants.map(([x, z, y, s], i) => <Plant key={i} p={[x, y, z]} s={s} />)}
    </>
  );
}
