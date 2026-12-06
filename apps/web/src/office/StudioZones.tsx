import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BEAN_BAGS, FOOSBALL, PING_PONG, ZONES } from '@foundry/shared';
import { canvasTexture } from './materials';
import { pingPongBall, rally, tableLive } from './play';

/**
 * The startup side of the studio, built procedurally (no extra downloads): bean bags in the Main Lounge, a ping-pong
 * table and a foosball table in the Play Zone, and quiet floor lettering naming each zone.
 */
type V3 = [number, number, number];
const M = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...o });
function Box({ p, s, m, r = [0, 0, 0] }: { p: V3; s: V3; m: THREE.Material; r?: V3 }) { return <mesh position={p} rotation={r} material={m} castShadow receiveShadow><boxGeometry args={s} /></mesh>; }
function Cyl({ p, r, h, m, rot = [0, 0, 0], seg = 12 }: { p: V3; r: number; h: number; m: THREE.Material; rot?: V3; seg?: number }) { return <mesh position={p} rotation={rot} material={m} castShadow><cylinderGeometry args={[r, r, h, seg]} /></mesh>; }

const metal = M('#2a3242', { metalness: 0.7, roughness: 0.35 });
const white = M('#f4f1ea', { roughness: 0.5 });

/** A slouchy fabric bean bag: a squashed sphere with a seat dent and a soft top roll. */
function BeanBag({ x, z, color }: { x: number; z: number; color: string }) {
  const fabric = useMemo(() => M(color, { roughness: 0.95 }), [color]);
  const dark = useMemo(() => M(new THREE.Color(color).multiplyScalar(0.78).getStyle(), { roughness: 0.95 }), [color]);
  const face = Math.atan2(-3.0 - x, 5.0 - z);
  return (
    <group position={[x, 0, z]} rotation={[0, face, 0]}>
      <mesh position={[0, 0.2, 0]} scale={[0.5, 0.24, 0.5]} material={fabric} castShadow receiveShadow><sphereGeometry args={[1, 28, 18]} /></mesh>
      <mesh position={[0, 0.36, -0.2]} scale={[0.42, 0.2, 0.22]} material={dark} castShadow><sphereGeometry args={[1, 24, 14]} /></mesh>
      <mesh position={[0, 0.39, 0.06]} scale={[0.3, 0.05, 0.28]} material={dark}><sphereGeometry args={[1, 18, 10]} /></mesh>
    </group>
  );
}

function PingPong() {
  const { x, z, w, d } = PING_PONG; const H = 0.76;
  const top = useMemo(() => {
    const tex = canvasTexture(1024, 572, (c, W, Hh) => {
      c.fillStyle = '#1f4f7a'; c.fillRect(0, 0, W, Hh);
      c.strokeStyle = '#ffffff'; c.lineWidth = 10; c.strokeRect(5, 5, W - 10, Hh - 10);
      c.lineWidth = 4; c.beginPath(); c.moveTo(0, Hh / 2); c.lineTo(W, Hh / 2); c.stroke();
    });
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
  }, []);
  const net = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f8f8f8', transparent: true, opacity: 0.55, roughness: 0.9, side: THREE.DoubleSide }), []);
  const paddleRed = useMemo(() => M('#c8423a', { roughness: 0.6 }), []); const paddleBlack = useMemo(() => M('#222831', { roughness: 0.6 }), []); const wood = useMemo(() => M('#a37a52'), []);
  const rest = useRef<THREE.Group>(null!); const ball = useRef<THREE.Mesh>(null!);
  const ballMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffb347', emissive: '#ff9a2e', emissiveIntensity: 0.35, roughness: 0.4 }), []);
  useFrame((st) => {
    const live = tableLive(0); rest.current.visible = !live; const r = rally(st.clock.elapsedTime); ball.current.visible = live && r.live;
    if (live && r.live) { const [bx, by, bz] = pingPongBall(r); ball.current.position.set(bx - x, by, bz - z); }
  });
  const legs: [number, number][] = [[-w / 2 + 0.25, -d / 2 + 0.2], [w / 2 - 0.25, -d / 2 + 0.2], [-w / 2 + 0.25, d / 2 - 0.2], [w / 2 - 0.25, d / 2 - 0.2]];
  return (
    <group position={[x, 0, z]}>
      <Box p={[0, H - 0.015, 0]} s={[w, 0.03, d]} m={top} />
      {legs.map(([lx, lz], i) => <Box key={i} p={[lx, (H - 0.03) / 2, lz]} s={[0.06, H - 0.03, 0.06]} m={metal} />)}
      <Box p={[0, 0.25, 0]} s={[w - 0.6, 0.04, 0.05]} m={metal} />
      {/* net and posts */}
      <mesh position={[0, H + 0.076, 0]} rotation={[0, Math.PI / 2, 0]} material={net}><planeGeometry args={[d + 0.12, 0.152]} /></mesh>
      <Cyl p={[0, H + 0.08, d / 2 + 0.07]} r={0.012} h={0.17} m={metal} /><Cyl p={[0, H + 0.08, -d / 2 - 0.07]} r={0.012} h={0.17} m={metal} />
      {/* paddles resting on the table, and the ball — put away while a game is on */}
      <group ref={rest}>
      <group position={[-w / 2 + 0.35, H + 0.01, 0.3]} rotation={[0, 0.6, 0]}><Cyl p={[0, 0, 0]} r={0.08} h={0.012} m={paddleRed} seg={20} /><Box p={[0.12, 0, 0]} s={[0.1, 0.02, 0.03]} m={wood} /></group>
      <group position={[w / 2 - 0.35, H + 0.01, -0.25]} rotation={[0, 2.5, 0]}><Cyl p={[0, 0, 0]} r={0.08} h={0.012} m={paddleBlack} seg={20} /><Box p={[0.12, 0, 0]} s={[0.1, 0.02, 0.03]} m={wood} /></group>
      <mesh position={[0.4, H + 0.02, -0.1]} material={white}><sphereGeometry args={[0.02, 12, 8]} /></mesh>
      </group>
      <mesh ref={ball} material={ballMat} visible={false}><sphereGeometry args={[0.024, 14, 10]} /></mesh>
    </group>
  );
}

function Foosball() {
  const { x, z, w, d } = FOOSBALL; const H = 0.92;
  const wood = useMemo(() => M('#5a3d2b', { roughness: 0.55 }), []); const field = useMemo(() => M('#3f8f4f', { roughness: 0.9 }), []);
  const redTeam = useMemo(() => M('#d24a3c'), []); const blueTeam = useMemo(() => M('#3c6fd2'), []); const grip = useMemo(() => M('#151a22'), []);
  const rods = [-0.45, -0.32, -0.13, 0.06, 0.25, 0.42]; // along x
  const rodRefs = useRef<(THREE.Group | null)[]>([]); const fball = useRef<THREE.Mesh>(null!);
  useFrame((st) => {
    const live = tableLive(2); const t = st.clock.elapsedTime;
    rodRefs.current.forEach((g, i) => { if (!g) return; g.position.z = live ? Math.sin(t * (2.1 + i * 0.37) + i) * 0.06 : 0; g.rotation.z = live ? Math.sin(t * (3.3 + i * 0.5) + i * 1.7) * 0.9 : 0; });
    if (live) fball.current.position.set(Math.sin(t * 1.9) * 0.45 + Math.sin(t * 5.3) * 0.05, H - 0.2, Math.sin(t * 2.7 + 1) * 0.22); else fball.current.position.set(0.02, H - 0.2, 0.05);
  });
  const team = [redTeam, blueTeam, redTeam, blueTeam, redTeam, blueTeam]; const men = [1, 2, 3, 3, 2, 1];
  return (
    <group position={[x, 0, z]}>
      {/* cabinet */}
      <Box p={[0, H - 0.12, d / 2 - 0.03]} s={[w, 0.24, 0.06]} m={wood} /><Box p={[0, H - 0.12, -d / 2 + 0.03]} s={[w, 0.24, 0.06]} m={wood} />
      <Box p={[w / 2 - 0.03, H - 0.12, 0]} s={[0.06, 0.24, d]} m={wood} /><Box p={[-w / 2 + 0.03, H - 0.12, 0]} s={[0.06, 0.24, d]} m={wood} />
      <Box p={[0, H - 0.22, 0]} s={[w - 0.1, 0.02, d - 0.1]} m={field} />
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz], i) => <Box key={i} p={[sx * (w / 2 - 0.08), (H - 0.24) / 2, sz * (d / 2 - 0.08)]} s={[0.08, H - 0.24, 0.08]} m={wood} />)}
      {/* rods cross the table along z and stick out both sides; little players hang from them */}
      {rods.map((rx, i) => (
        <group key={i} position={[rx, H - 0.1, 0]} ref={(g) => { rodRefs.current[i] = g; }}>
          <Cyl p={[0, 0, 0]} r={0.008} h={d + 0.36} m={metal} rot={[Math.PI / 2, 0, 0]} />
          <Cyl p={[0, 0, (i % 2 ? 1 : -1) * (d / 2 + 0.15)]} r={0.018} h={0.1} m={grip} rot={[Math.PI / 2, 0, 0]} />
          {Array.from({ length: men[i] }, (_, k) => <Box key={k} p={[0, -0.05, (k - (men[i] - 1) / 2) * (d / (men[i] + 1))]} s={[0.025, 0.09, 0.03]} m={team[i]} />)}
        </group>
      ))}
      <mesh ref={fball} position={[0.02, H - 0.2, 0.05]} material={white}><sphereGeometry args={[0.017, 12, 8]} /></mesh>
    </group>
  );
}

/** Zone names lettered into the floor: readable from the default camera, quiet enough not to compete with the team. */
function ZoneLabel({ label, x, z, color }: { label: string; x: number; z: number; color: string }) {
  const { mat, w } = useMemo(() => {
    const text = label.toUpperCase();
    const tex = canvasTexture(1024, 128, (c, W, Hh) => {
      c.clearRect(0, 0, W, Hh); c.font = '600 64px "Inter", "Helvetica Neue", Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = color; c.globalAlpha = 0.9; c.fillText(text.split('').join(String.fromCharCode(8202)), W / 2, Hh / 2);
    });
    return { mat: new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }), w: Math.min(3.4, 0.2 * text.length + 0.6) };
  }, [label, color]);
  return <mesh position={[x, 0.012, z]} rotation={[-Math.PI / 2, 0, 0]} material={mat} renderOrder={1}><planeGeometry args={[w, w / 8]} /></mesh>;
}

export function StudioZones() {
  return (
    <>
      {BEAN_BAGS.map((b, i) => <BeanBag key={i} {...b} />)}
      <PingPong /><Foosball />
      {ZONES.map((zn) => <ZoneLabel key={zn.id} label={zn.label} x={zn.labelAt.x} z={zn.labelAt.z} color={zn.color} />)}
    </>
  );
}
