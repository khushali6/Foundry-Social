import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LOUNGE_AREA, MEETING_ROOM } from '@foundry/shared';
import { useStore } from '../store';
import { brickTexture, canvasTexture, neonTexture, plankTexture, redraw, skyTexture, windowTexture, wrapText } from './materials';

const M = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });
type V3 = [number, number, number];
function Box({ p, s, m, r = [0, 0, 0], shadow = true }: { p: V3; s: V3; m: THREE.Material; r?: V3; shadow?: boolean }) { return <mesh position={p} rotation={r} material={m} castShadow={shadow} receiveShadow><boxGeometry args={s} /></mesh>; }
const glass = new THREE.MeshPhysicalMaterial({ color: '#9cc8ff', transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
const frameMat = M('#171a2e', { metalness: 0.6, roughness: 0.35 });

function Floor() {
  const tex = useMemo(() => plankTexture(), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.05 }), [tex]);
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} material={mat} receiveShadow><planeGeometry args={[30, 22]} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.4, 0.012, 1.2]} receiveShadow><planeGeometry args={[11, 8.5]} /><meshStandardMaterial color="#2b2046" roughness={1} /></mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0.4, 0.016, 1.2]}><planeGeometry args={[10.2, 7.7]} /><meshStandardMaterial color="#3a2d68" roughness={1} transparent opacity={0.55} /></mesh>
      {/* floor edge trim + neon */}
      <Box p={[0, 0.06, -10.95]} s={[30, 0.12, 0.1]} m={M('#0f1020')} shadow={false} />
      <mesh position={[0, 0.14, -10.88]}><boxGeometry args={[30, 0.03, 0.03]} /><meshBasicMaterial color="#8b5cf6" toneMapped={false} /></mesh>
      <mesh position={[-14.88, 0.14, 0]}><boxGeometry args={[0.03, 0.03, 22]} /><meshBasicMaterial color="#22d3ee" toneMapped={false} /></mesh>
    </>
  );
}

function BackWallWindows() {
  const mullions = [-15, -10, -5, 0, 5, 10, 15];
  return (
    <group position={[0, 0, -11]}>
      <Box p={[0, 0.5, 0]} s={[30, 1, 0.3]} m={M('#14142a')} />
      <Box p={[0, 7.6, 0]} s={[30, 0.5, 0.3]} m={frameMat} shadow={false} />
      <mesh position={[0, 4.3, 0]} material={glass}><planeGeometry args={[30, 6.6]} /></mesh>
      {mullions.map((x) => <Box key={x} p={[x, 4.3, 0]} s={[0.16, 6.6, 0.2]} m={frameMat} shadow={false} />)}
      <Box p={[0, 2.5, 0]} s={[30, 0.1, 0.18]} m={frameMat} shadow={false} />
    </group>
  );
}
function LeftWall() {
  const tex = useMemo(() => brickTexture(), []);
  return (
    <group position={[-15, 0, 0]}>
      <mesh position={[0, 3.8, 0]} rotation={[0, Math.PI / 2, 0]} receiveShadow><planeGeometry args={[22, 7.6]} /><meshStandardMaterial map={tex} roughness={0.9} /></mesh>
      <Box p={[0.1, 0.5, 0]} s={[0.3, 1, 22]} m={M('#0f1020')} shadow={false} />
      <Box p={[0.1, 7.6, 0]} s={[0.3, 0.3, 22]} m={frameMat} shadow={false} />
    </group>
  );
}

function Skyline() {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const tex = useMemo(() => windowTexture(), []);
  const data = useMemo(() => {
    let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const out: { x: number; z: number; w: number; h: number; d: number }[] = [];
    for (let i = 0; i < 90; i++) { const row = Math.floor(i / 30); out.push({ x: -70 + (i % 30) * 5.6 + rnd() * 2, z: -20 - row * 26 - rnd() * 8, w: 3 + rnd() * 5, h: 14 + rnd() * (row === 0 ? 34 : 60), d: 3 + rnd() * 5 }); }
    for (let i = 0; i < 22; i++) out.push({ x: 28 + rnd() * 40, z: -15 + i * 4 - rnd() * 3, w: 3 + rnd() * 4, h: 12 + rnd() * 30, d: 3 + rnd() * 4 });
    return out;
  }, []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const col = new THREE.Color();
    data.forEach((b, i) => { m.compose(new THREE.Vector3(b.x, b.h / 2 - 2, b.z), q, new THREE.Vector3(b.w, b.h, b.d)); ref.current.setMatrixAt(i, m); ref.current.setColorAt(i, col.set(i % 5 === 0 ? '#2a1a4a' : i % 3 === 0 ? '#161a3a' : '#1c1535')); });
    ref.current.instanceMatrix.needsUpdate = true; if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  }, [data]);
  const lights = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((s) => { if (lights.current) lights.current.opacity = 0.65 + Math.sin(s.clock.elapsedTime * 1.2) * 0.15 + (Math.sin(s.clock.elapsedTime * 7.3) > 0.97 ? 0.2 : 0); });
  return (
    <group>
      <instancedMesh ref={ref} args={[undefined, undefined, data.length]}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.85} roughness={0.6} /></instancedMesh>
      {data.filter((_, i) => i % 6 === 0).map((b, i) => <mesh key={i} position={[b.x, b.h - 1.7, b.z + b.d / 2 + 0.1]}><sphereGeometry args={[0.25, 8, 8]} /><meshBasicMaterial ref={i === 0 ? lights : undefined} color="#ff3b5c" toneMapped={false} transparent /></mesh>)}
      {[[-22, 26, -40, '#ff4fd8', 8, 3.4], [30, 20, -48, '#22d3ee', 9, 3.8], [8, 34, -60, '#a78bfa', 12, 5]].map(([x, y, z, c, w, h], i) => <mesh key={i} position={[x as number, y as number, z as number]}><planeGeometry args={[w as number, h as number]} /><meshBasicMaterial color={c as string} toneMapped={false} transparent opacity={0.8} /></mesh>)}
      <mesh position={[-34, 58, -120]}><sphereGeometry args={[7, 24, 18]} /><meshBasicMaterial color="#e9e4ff" toneMapped={false} fog={false} /></mesh>
      <mesh><sphereGeometry args={[260, 24, 16]} /><meshBasicMaterial map={useMemo(() => skyTexture(), [])} side={THREE.BackSide} fog={false} toneMapped={false} /></mesh>
    </group>
  );
}

function Helicopter() {
  const g = useRef<THREE.Group>(null!); const rotor = useRef<THREE.Mesh>(null!); const blink = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((s) => { const t = s.clock.elapsedTime * 0.12; g.current.position.set(Math.cos(t) * 34 + 4, 22 + Math.sin(t * 2) * 1.5, -30 + Math.sin(t) * 10); g.current.rotation.y = -t + Math.PI; rotor.current.rotation.y = s.clock.elapsedTime * 30; blink.current.opacity = Math.sin(s.clock.elapsedTime * 5) > 0 ? 1 : 0.1; });
  return (
    <group ref={g} scale={1.4}>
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

function MeetingRoom() {
  const { cx, cz, w, d } = MEETING_ROOM; const doorX = cx - 0.2;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, 0.02, cz]} receiveShadow><planeGeometry args={[w, d]} /><meshStandardMaterial color="#2a2547" roughness={0.9} /></mesh>
      <mesh position={[cx + w / 2, 1.6, cz]} material={glass}><boxGeometry args={[0.04, 3.2, d]} /></mesh>
      <mesh position={[cx - 1.9, 1.6, cz + d / 2]} material={glass}><boxGeometry args={[2.8, 3.2, 0.04]} /></mesh>
      <mesh position={[cx + 1.85, 1.6, cz + d / 2]} material={glass}><boxGeometry args={[2.2, 3.2, 0.04]} /></mesh>
      <Box p={[cx + w / 2, 3.25, cz]} s={[0.1, 0.1, d]} m={frameMat} shadow={false} /><Box p={[cx, 3.25, cz + d / 2]} s={[w, 0.1, 0.1]} m={frameMat} shadow={false} />
      <Box p={[doorX - 1.5 - 0.0, 1.6, cz + d / 2]} s={[0.08, 3.2, 0.1]} m={frameMat} shadow={false} /><Box p={[cx + 0.75, 1.6, cz + d / 2]} s={[0.08, 3.2, 0.1]} m={frameMat} shadow={false} />
      <mesh position={[cx, 0.74, cz]} castShadow receiveShadow><boxGeometry args={[3.4, 0.08, 1.7]} /><meshStandardMaterial color="#c9a37e" roughness={0.4} /></mesh>
      <Box p={[cx, 0.37, cz]} s={[0.5, 0.74, 0.5]} m={M('#2b2d3a')} />
      {[[-1.6, -0.5, 0], [-1.6, 0.5, 0], [1.6, -0.5, Math.PI], [1.6, 0.5, Math.PI], [0, -1.2, Math.PI / 2], [0, 1.2, -Math.PI / 2]].map(([x, z, r], i) => <group key={i} position={[cx + (x as number) * 1.0 + ((x as number) > 0 ? 0.0 : 0), 0, cz + (z as number)]} rotation={[0, r as number, 0]}><Box p={[0, 0.46, 0]} s={[0.5, 0.07, 0.5]} m={M('#3b3566')} /><Box p={[0, 0.8, -0.24]} s={[0.5, 0.6, 0.06]} m={M('#3b3566')} /></group>)}
      <mesh position={[cx - w / 2 + 0.06, 1.9, cz]} rotation={[0, Math.PI / 2, 0]}><planeGeometry args={[4.2, 1.9]} /><meshStandardMaterial color="#e7e9f5" emissive="#ffffff" emissiveIntensity={0.12} /></mesh>
      <pointLight position={[cx, 2.8, cz]} intensity={14} distance={9} color="#b4a0ff" />
    </group>
  );
}

function Lounge() {
  const { cx, cz, w } = LOUNGE_AREA;
  const sofa = M('#3d2f6b', { roughness: 0.9 });
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, 0.02, cz]} receiveShadow><planeGeometry args={[w, 5]} /><meshStandardMaterial color="#2c1f45" roughness={1} /></mesh>
      <group position={[cx, 0, cz - 2.0]}>
        <Box p={[0, 0.25, 0]} s={[5.6, 0.5, 1.2]} m={sofa} /><Box p={[0, 0.8, -0.5]} s={[5.6, 0.7, 0.28]} m={sofa} />
        <Box p={[-2.9, 0.45, 0]} s={[0.3, 0.9, 1.2]} m={sofa} /><Box p={[2.9, 0.45, 0]} s={[0.3, 0.9, 1.2]} m={sofa} />
        {[-1.8, 0, 1.8].map((x) => <Box key={x} p={[x, 0.58, 0.05]} s={[1.6, 0.14, 1.0]} m={M('#5b46a1')} shadow={false} />)}
      </group>
      <mesh position={[cx, 0.3, cz + 0.2]} castShadow><cylinderGeometry args={[0.8, 0.8, 0.06, 24]} /><meshStandardMaterial color="#d4b48c" roughness={0.4} /></mesh>
      <mesh position={[cx, 0.16, cz + 0.2]}><cylinderGeometry args={[0.08, 0.08, 0.3, 8]} /><meshStandardMaterial color="#2b2d3a" /></mesh>
      <pointLight position={[cx, 2.5, cz]} intensity={12} distance={8} color="#ffb86b" />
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

function Crates() {
  const crate = M('#6b6a3a', { roughness: 0.8 }); const band = M('#2b2d1b');
  return (
    <group position={[13.2, 0, 8.6]}>
      {[[0, 0, 0, 1.3], [1.4, 0, 0.2, 1.1], [0.4, 1.3, 0.1, 1.0]].map(([x, y, z, s], i) => <group key={i} position={[x as number, (y as number) + (s as number) / 2, z as number]} rotation={[0, 0.2 * i, 0]}><Box p={[0, 0, 0]} s={[s as number, s as number, s as number]} m={crate} /><Box p={[0, 0, 0]} s={[(s as number) + 0.02, 0.12, (s as number) + 0.02]} m={band} shadow={false} /></group>)}
      <mesh position={[1.4, 1.35, 0.2]} castShadow><sphereGeometry args={[0.34, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62]} /><meshStandardMaterial color="#555b36" roughness={0.6} metalness={0.2} /></mesh>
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
    <group position={p} rotation={[0, Math.PI / 2, 0]}>
      <Box p={[0, 1.2, -0.05]} s={[2.5, 2.4, 0.08]} m={M('#2a2038')} /><Box p={[-1.25, 1.2, 0.1]} s={[0.06, 2.4, 0.4]} m={M('#3a2c4f')} /><Box p={[1.25, 1.2, 0.1]} s={[0.06, 2.4, 0.4]} m={M('#3a2c4f')} />
      {[0.2, 0.75, 1.3, 1.85, 2.4].map((y) => <Box key={y} p={[0, y, 0.1]} s={[2.5, 0.05, 0.4]} m={M('#3a2c4f')} shadow={false} />)}
      <instancedMesh ref={ref} args={[undefined, undefined, 56]} position={[0, 0, 0.1]}><boxGeometry args={[1, 1, 1]} /><meshStandardMaterial roughness={0.7} /></instancedMesh>
    </group>
  );
}

/** The big wall TV: current mission, progress, task counts — all from live backend state. */
function MissionTV() {
  const draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const st = useStore.getState(); const list = Object.values(st.workflows).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const wf = list.find((x) => ['planning', 'running', 'paused', 'needs_attention'].includes(x.status)) ?? list[0];
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#120c33'); g.addColorStop(1, '#0a1230'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#a78bfa'; ctx.font = '700 22px system-ui'; ctx.fillText('CURRENT MISSION', 36, 56);
    if (!wf) { ctx.fillStyle = '#e8e9ff'; ctx.font = '600 38px system-ui'; ctx.fillText('No active mission', 36, 130); ctx.fillStyle = '#8b8fb8'; ctx.font = '500 24px system-ui'; ctx.fillText('Give your team an objective to begin.', 36, 180); return; }
    ctx.fillStyle = '#ffffff'; ctx.font = '700 34px system-ui'; wrapText(ctx, wf.title, 36, 110, w - 72, 42, 2);
    const color = wf.status === 'completed' ? '#34d399' : wf.status === 'failed' ? '#f87171' : wf.status === 'needs_attention' ? '#fbbf24' : '#a78bfa';
    ctx.fillStyle = color; ctx.font = '700 22px system-ui'; ctx.fillText(wf.status.replace('_', ' ').toUpperCase(), 36, 218);
    ctx.fillStyle = '#1b2147'; ctx.fillRect(36, 240, w - 72, 22); ctx.fillStyle = color; ctx.fillRect(36, 240, (w - 72) * wf.progress, 22);
    ctx.fillStyle = '#e8e9ff'; ctx.font = '700 28px system-ui'; ctx.textAlign = 'right'; ctx.fillText(`${Math.round(wf.progress * 100)}%`, w - 36, 220); ctx.textAlign = 'left';
    const done = wf.tasks.filter((t) => t.status === 'done').length; const run = wf.tasks.filter((t) => t.status === 'running').length; const fail = wf.tasks.filter((t) => t.status === 'failed').length;
    ctx.font = '500 22px system-ui'; ctx.fillStyle = '#8b8fb8'; ctx.fillText(`${done}/${wf.tasks.length} tasks done · ${run} running${fail ? ` · ${fail} failed` : ''} · ${wf.tokensUsed.toLocaleString()} tokens`, 36, 300);
  };
  const tex = useMemo(() => canvasTexture(1024, 340, draw), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let t: ReturnType<typeof setTimeout> | null = null; const unsub = useStore.subscribe((s, p) => { if (s.workflows !== p.workflows && !t) t = setTimeout(() => { t = null; redraw(tex, draw); }, 300); }); return () => { unsub(); if (t) clearTimeout(t); }; }, [tex]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <group position={[-14.8, 3.6, 0.8]} rotation={[0, Math.PI / 2, 0]}>
      <Box p={[0, 0, -0.03]} s={[6.1, 2.15, 0.08]} m={M('#0b0b16', { metalness: 0.5 })} shadow={false} />
      <mesh position={[0, 0, 0.02]}><planeGeometry args={[5.9, 1.96]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
      <pointLight position={[0.3, 0, 1.5]} intensity={10} distance={8} color="#8b7bff" />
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
    <group position={[8.5, 3.5, -10.78]}>
      <Box p={[0, 0, -0.02]} s={[4.3, 2.9, 0.08]} m={M('#b8bbd8', { metalness: 0.4 })} shadow={false} />
      <mesh position={[0, 0, 0.03]}><planeGeometry args={[4.1, 2.7]} /><meshBasicMaterial map={tex} toneMapped={false} /></mesh>
    </group>
  );
}
function NeonSign() {
  const tex = useMemo(() => neonTexture('Foundry', '#a78bfa'), []);
  const mat = useRef<THREE.MeshBasicMaterial>(null!);
  useFrame((s) => { if (mat.current) mat.current.opacity = 0.92 + Math.sin(s.clock.elapsedTime * 2.2) * 0.06; });
  return <mesh position={[-4.6, 5.5, -10.7]}><planeGeometry args={[7.6, 1.9]} /><meshBasicMaterial ref={mat} map={tex} transparent toneMapped={false} depthWrite={false} /></mesh>;
}

export function Lights({ quality }: { quality: 'high' | 'low' }) {
  return (
    <>
      <ambientLight intensity={0.55} color="#9f93ff" />
      <hemisphereLight args={['#8b7bff', '#3a2418', 0.75]} />
      <directionalLight position={[16, 26, 14]} intensity={1.35} color="#c9d4ff" castShadow={quality === 'high'} shadow-mapSize={[2048, 2048]} shadow-camera-left={-22} shadow-camera-right={22} shadow-camera-top={20} shadow-camera-bottom={-20} shadow-camera-near={1} shadow-camera-far={70} shadow-bias={-0.0004} />
      <pointLight position={[-6, 5, -8]} intensity={90} distance={26} color="#8b5cf6" />
      <pointLight position={[8, 5, -7]} intensity={70} distance={24} color="#22d3ee" />
      <pointLight position={[-8, 4, 6]} intensity={50} distance={20} color="#ff7ad9" />
      <pointLight position={[7, 4, 6]} intensity={50} distance={20} color="#ffb86b" />
    </>
  );
}

export function Environment3D() {
  return (
    <>
      <Floor /><BackWallWindows /><LeftWall /><Skyline /><Helicopter /><MeetingRoom /><Lounge /><MissionTV /><TaskBoard /><NeonSign /><Crates />
      <Bookshelf p={[-14.6, 0, 5.5]} />
      <group position={[-12.4, 0, 0.8]} rotation={[0, -Math.PI / 2, 0]}>
        <Box p={[0, 0.25, 0]} s={[2.8, 0.5, 1.1]} m={M('#3d2f6b')} /><Box p={[0, 0.8, 0.5]} s={[2.8, 0.7, 0.25]} m={M('#3d2f6b')} /><Box p={[0, 0.58, 0]} s={[2.5, 0.14, 0.9]} m={M('#5b46a1')} shadow={false} />
        <Cat p={[-0.5, 0.65, 0]} r={0.4} />
      </group>
      {[[-14, 0, -3.2], [14, 0, -2], [-14, 0, 9.5], [3.5, 0, -9.8], [14, 0, 5]].map((p, i) => <Plant key={i} p={p as V3} s={0.9 + (i % 3) * 0.2} />)}
      <Plant p={[-4, 0, 9]} s={1} />
      <Box p={[0.4, 0.014, 1.2]} s={[0, 0, 0]} m={M('#000')} shadow={false} />
    </>
  );
}
