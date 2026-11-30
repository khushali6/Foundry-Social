import { Suspense, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, OrthographicCamera } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { DESK_SLOTS, FLOOR, resolveLocation } from '@foundry/shared';
import { useStore } from '../store';
import { Character } from './Character';
import { Desk } from './Desk';
import { Environment3D, Lights } from './Environment';
import { setSpriteFiltering } from './pixelChar';

/** True isometric: the camera looks along (-1,-1,-1). +x runs down-right on screen, +z down-left. */
const DIR = new THREE.Vector3(1, 1, 1).normalize();
const DIST = 80;
const CENTER = new THREE.Vector3((FLOOR.minX + FLOOR.maxX) / 2 - 1.0, 1.0, (FLOOR.minZ + FLOOR.maxZ) / 2 - 2.6);
/** Pixels per world unit that fits the loft in the window; sprite pixels are ≈0.041·S css px, so we render one art pixel per ~S·0.041 screen px. */
const fitZoom = (w: number, h: number) => Math.max(56, Math.min(170, 1.12 * Math.min(w / 21.2, h / 12.6)));

function CameraRig({ base }: { base: number }) {
  const controls = useRef<any>(null); const { camera, size } = useThree();
  const anim = useRef<{ t: number; fromT: THREE.Vector3; toT: THREE.Vector3; fromZ: number; toZ: number } | null>(null);
  const focusReq = useStore((s) => s.focusRequest); const resetReq = useStore((s) => s.resetRequest); const zoomReq = useStore((s) => s.zoomRequest);
  const fly = (toT: THREE.Vector3, toZ: number) => { if (!controls.current) return; anim.current = { t: 0, fromT: controls.current.target.clone(), toT, fromZ: (camera as THREE.OrthographicCamera).zoom, toZ }; };
  const place = (target: THREE.Vector3) => { camera.position.copy(target).addScaledVector(DIR, DIST); camera.lookAt(target); };
  useEffect(() => { const t = controls.current?.target ?? CENTER.clone(); place(t); (camera as THREE.OrthographicCamera).zoom = base; camera.updateProjectionMatrix(); }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (resetReq) fly(CENTER.clone(), base); }, [resetReq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (zoomReq) { const cam = camera as THREE.OrthographicCamera; anim.current = null; cam.zoom = Math.max(base * 0.55, Math.min(base * 3.2, cam.zoom * zoomReq.f)); cam.updateProjectionMatrix(); } }, [zoomReq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!focusReq) return; const p = useStore.getState().presence[focusReq.agentId]; if (!p) return;
    const spot = resolveLocation(p.location); fly(new THREE.Vector3(spot.x, 1.2, spot.z), base * 1.6);
  }, [focusReq]); // eslint-disable-line react-hooks/exhaustive-deps
  useFrame((_, dt) => {
    const a = anim.current; if (!a || !controls.current) return; const cam = camera as THREE.OrthographicCamera;
    a.t = Math.min(1, a.t + dt / 0.9); const e = 1 - Math.pow(1 - a.t, 3);
    const t = new THREE.Vector3().lerpVectors(a.fromT, a.toT, e); controls.current.target.copy(t); place(t); cam.zoom = a.fromZ + (a.toZ - a.fromZ) * e; cam.updateProjectionMatrix(); controls.current.update();
    if (a.t >= 1) anim.current = null;
  });
  void size;
  return <OrbitControls ref={controls} makeDefault enableRotate={false} enableDamping dampingFactor={0.12} target={CENTER} zoomSpeed={0.8} minZoom={base * 0.55} maxZoom={base * 3.2} screenSpacePanning mouseButtons={{ LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }} touches={{ ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN }} onStart={() => { anim.current = null; }} />;
}

export function OfficeScene() {
  const order = useStore((s) => s.order); const agents = useStore((s) => s.agents); const quality = useStore((s) => s.quality); const pixel = useStore((s) => s.pixel); const onOffice = useStore((s) => s.tab === 'office');
  const [visible, setVisible] = useState(!document.hidden);
  const [vp, setVp] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => { const f = () => setVisible(!document.hidden); document.addEventListener('visibilitychange', f); const r = () => setVp({ w: window.innerWidth, h: window.innerHeight }); window.addEventListener('resize', r); return () => { document.removeEventListener('visibilitychange', f); window.removeEventListener('resize', r); }; }, []);
  const bySlot = new Map(order.map((id) => [agents[id]?.deskSlot, agents[id]]));
  useEffect(() => { setSpriteFiltering(pixel !== 'chunky'); }, [pixel]);
  const hi = quality === 'high'; const base = fitZoom(vp.w, vp.h);
  // One art pixel ≈ one render pixel: sprite pixels are ~0.041·zoom css px wide, so render at 1/that scale and upscale with nearest-neighbour.
  const px = Math.max(2, Math.min(5, Math.round(base * 0.041)));
  const dpr = pixel === 'chunky' ? 1 / px : pixel === 'fine' ? 1 / Math.max(1.5, px / 2) : hi ? Math.min(window.devicePixelRatio || 1, 1.75) : 1;
  return (
    <Canvas
      className={pixel !== 'smooth' ? 'pixelated' : ''} shadows={hi} dpr={dpr} frameloop={visible && onOffice ? 'always' : 'never'} gl={{ antialias: pixel === 'smooth' && hi, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.1 }}
      onPointerMissed={() => useStore.getState().selectAgent(null)} aria-label="Isometric office view"
    >
      <OrthographicCamera makeDefault position={[CENTER.x + DIST, CENTER.y + DIST, CENTER.z + DIST]} zoom={base} near={0.1} far={600} />
      <color attach="background" args={['#0b0820']} />
      <Suspense fallback={null}>
        <Lights quality={quality} />
        <Environment3D />
        {DESK_SLOTS.map((d) => <Desk key={d.slot} slot={d.slot} agent={bySlot.get(d.slot)} />)}
        {order.map((id) => agents[id]?.enabled ? <Character key={id} agent={agents[id]} /> : null)}
        <CameraRig base={base} />
        {hi && <EffectComposer multisampling={0}><Bloom intensity={0.5} luminanceThreshold={0.78} luminanceSmoothing={0.2} mipmapBlur /><Vignette eskil={false} offset={0.25} darkness={0.5} /></EffectComposer>}
      </Suspense>
    </Canvas>
  );
}
