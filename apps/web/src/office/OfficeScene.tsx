import { Suspense, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer, N8AO, SMAA, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { DESK_SLOTS, resolveLocation } from '@foundry/shared';
import { useStore } from '../store';
import { Character, LabelLayout } from './Character';
import { preloadCore } from './models';
import { Desk } from './Desk';
import { Environment3D, Lights } from './Environment';

const HOME = { pos: new THREE.Vector3(6.6, 9.4, 15.6), target: new THREE.Vector3(2.8, 0.6, 2.5) };

/** Smoothly flies the orbit camera to a focused agent / back home, without fighting the user's own orbiting. */
/** Default framing: pull back on narrower/shorter windows so all six workstations stay in view. */
function homePos(size: { width: number; height: number }) { const aspect = size.width / Math.max(1, size.height); const k = Math.min(1.35, Math.max(1, 1.78 / aspect)) * (size.height < 960 ? 1.08 : 1); return HOME.target.clone().add(HOME.pos.clone().sub(HOME.target).multiplyScalar(k)); }
function CameraRig() {
  const controls = useRef<any>(null); const { camera, size } = useThree();
  // Home overlays (hero, cards, footer) cover the lower part of the window: shift the projection so the office sits in the free area.
  const tab = useStore((s) => s.tab);
  useEffect(() => { const cam = camera as THREE.PerspectiveCamera; if (tab === 'office' && size.height > 700) cam.setViewOffset(size.width, size.height, 0, Math.round(size.height * 0.07), size.width, size.height); else cam.clearViewOffset(); cam.updateProjectionMatrix(); }, [camera, size.width, size.height, tab]);
  const anim = useRef<{ t: number; fromPos: THREE.Vector3; fromTarget: THREE.Vector3; toPos: THREE.Vector3; toTarget: THREE.Vector3 } | null>(null);
  const focusReq = useStore((s) => s.focusRequest); const resetReq = useStore((s) => s.resetRequest); const zoomReq = useStore((s) => s.zoomRequest);
  const fly = (toTarget: THREE.Vector3, toPos: THREE.Vector3) => { if (!controls.current) return; anim.current = { t: 0, fromPos: camera.position.clone(), fromTarget: controls.current.target.clone(), toPos, toTarget }; };
  useEffect(() => { if (resetReq) fly(HOME.target.clone(), homePos(size)); }, [resetReq]);
  useEffect(() => { if (!anim.current && controls.current) { camera.position.copy(homePos(size)); controls.current.target.copy(HOME.target); controls.current.update(); } }, [size.width, size.height]); // eslint-disable-line react-hooks/exhaustive-deps // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (zoomReq && controls.current) { const c = controls.current; const dir = camera.position.clone().sub(c.target); const len = Math.max(c.minDistance, Math.min(c.maxDistance, dir.length() / zoomReq.f)); camera.position.copy(c.target).add(dir.setLength(len)); c.update(); } }, [zoomReq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focusReq) return; const p = useStore.getState().presence[focusReq.agentId]; if (!p) return;
    const spot = resolveLocation(p.location); const target = new THREE.Vector3(spot.x, 1.05, spot.z);
    fly(target, target.clone().add(new THREE.Vector3(1.6, 3.3, 4.6)));
  }, [focusReq]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((_, dt) => {
    const a = anim.current; if (!a || !controls.current) return;
    a.t = Math.min(1, a.t + dt / 1.1); const e = 1 - Math.pow(1 - a.t, 3);
    camera.position.lerpVectors(a.fromPos, a.toPos, e); controls.current.target.lerpVectors(a.fromTarget, a.toTarget, e); controls.current.update();
    if (a.t >= 1) anim.current = null;
  });
  return <OrbitControls ref={controls} makeDefault enableDamping dampingFactor={0.08} target={HOME.target} minDistance={5} maxDistance={44} minPolarAngle={0.5} maxPolarAngle={1.48} minAzimuthAngle={-0.7} maxAzimuthAngle={1.1} panSpeed={0.8} onStart={() => { anim.current = null; }} />;
}

preloadCore();
function DebugHook() { const { scene, gl } = useThree(); useEffect(() => { if (/[?&]debug/.test(window.location.search)) Object.assign(window, { __scene: scene, __gl: gl }); }, [scene, gl]); return null; }
export function OfficeScene() {
  const order = useStore((s) => s.order); const agents = useStore((s) => s.agents); const quality = useStore((s) => s.quality); const onOffice = useStore((s) => s.tab === 'office');
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => { const f = () => setVisible(!document.hidden); document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f); }, []);
  const bySlot = new Map(order.map((id) => [agents[id]?.deskSlot, agents[id]]));
  const hi = quality === 'high';
  return (
    <Canvas
      shadows={hi ? 'soft' : false} dpr={hi ? [1, 1.75] : 1} frameloop={visible && onOffice ? 'always' : 'never'} gl={{ alpha: true, antialias: !hi, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.0 }}
      camera={{ position: HOME.pos.toArray(), fov: 33, near: 0.5, far: 600 }} onPointerMissed={() => useStore.getState().selectAgent(null)} aria-label="3D office view"
    >
      <Suspense fallback={null}>
        <Lights quality={quality} />
        <Environment3D quality={quality} /><LabelLayout /><DebugHook />
        {DESK_SLOTS.filter((d) => bySlot.get(d.slot)).map((d) => <Desk key={d.slot} slot={d.slot} agent={bySlot.get(d.slot)} />)}
        {order.map((id) => agents[id]?.enabled ? <Character key={id} agent={agents[id]} /> : null)}
        <CameraRig />
        {hi && <EffectComposer multisampling={0}><N8AO aoRadius={0.45} distanceFalloff={1} intensity={1.3} halfRes quality="medium" /><SMAA /><Bloom intensity={0.3} luminanceThreshold={0.92} luminanceSmoothing={0.3} mipmapBlur /><Vignette eskil={false} offset={0.3} darkness={0.32} /></EffectComposer>}
      </Suspense>
    </Canvas>
  );
}
