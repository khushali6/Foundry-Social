import { useMemo } from 'react';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';

/** CC0 GLB pipeline (see public/assets/LICENSES.md). Models are meshopt-compressed; drei's useGLTF enables the decoder. */
export const SC = 2.05; // Kenney kit units → metres-ish: a 0.73-wide kit desk becomes 1.5 wide, a 0.78-tall mini character 1.6 tall
export const asset = (p: string) => `/assets/models/${p}`;

/** Studio palette for the Kenney kit's named materials: walnut wood, slate-blue upholstery, brushed metal. */
const PALETTE: Record<string, [string, number, number]> = { wood: ['#8a6446', 0.55, 0.05], woodDark: ['#4b3628', 0.6, 0.05], carpet: ['#3f5679', 0.9, 0], carpetBlue: ['#4f78b0', 0.9, 0], carpetDarker: ['#2b3a57', 0.95, 0], carpetWhite: ['#cdd5e4', 0.9, 0], plant: ['#3f9a5c', 0.7, 0], metal: ['#a9b4c6', 0.35, 0.7], metalMedium: ['#6a7587', 0.4, 0.6], metalDark: ['#1d2431', 0.45, 0.4], lamp: ['#ffe9c4', 0.4, 0] };
function restyle(m: THREE.Material): THREE.Material { const std = m as THREE.MeshStandardMaterial; const p = PALETTE[std.name]; if (!p || !std.color) return m; const c = std.clone(); c.color.set(p[0]); c.roughness = p[1]; c.metalness = p[2]; if (std.name === 'lamp') { c.emissive = new THREE.Color('#ffd9a0'); c.emissiveIntensity = 0.8; } return c; }
interface Prepared { root: THREE.Group; size: THREE.Vector3 }
const cache = new WeakMap<THREE.Object3D, Prepared>();
/** Clone a static GLB, move its origin to the centre of its footprint at floor level, enable shadows. */
export function prepare(src: THREE.Object3D): Prepared {
  const hit = cache.get(src); if (hit) return { root: hit.root.clone(true) as THREE.Group, size: hit.size };
  const inner = src.clone(true); inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner); const c = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3());
  inner.position.set(-c.x, -box.min.y, -c.z);
  inner.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.material = Array.isArray(m.material) ? m.material.map(restyle) : restyle(m.material); const mat = m.material as THREE.MeshStandardMaterial; if (mat && 'envMapIntensity' in mat) mat.envMapIntensity = 0.9; } });
  const root = new THREE.Group(); root.add(inner); cache.set(src, { root, size });
  return { root: root.clone(true) as THREE.Group, size };
}

type V3 = [number, number, number];
export function Prop({ file, pos = [0, 0, 0], rot = 0, s = SC, mirror = false, children }: { file: string; pos?: V3; rot?: number; s?: number | V3; mirror?: boolean; children?: React.ReactNode }) {
  const { scene } = useGLTF(file) as unknown as { scene: THREE.Group };
  const obj = useMemo(() => prepare(scene).root, [scene]);
  const sc: V3 = typeof s === 'number' ? [mirror ? -s : s, s, s] : s;
  return <group position={pos} rotation={[0, rot, 0]} scale={sc}><primitive object={obj} />{children}</group>;
}
export function sizeOf(file: string, s = SC): THREE.Vector3 { const { scene } = useGLTF(file) as unknown as { scene: THREE.Group }; return prepare(scene).size.clone().multiplyScalar(s); }

/** The studio team in casual clothes (Microsoft Rocketbox "Adults" avatars, MIT). Extra agents reuse the pool by desk slot. */
const PEOPLE: Record<string, { file: string; gender: 'f' | 'm' }> = {
  mira: { file: 'Female_Adult_01', gender: 'f' }, noah: { file: 'Male_Adult_08', gender: 'm' }, bobo: { file: 'Male_Adult_05', gender: 'm' },
  ava: { file: 'Female_Adult_03', gender: 'f' }, nia: { file: 'Female_Adult_05', gender: 'f' }, leo: { file: 'Male_Adult_02', gender: 'm' },
  pip: { file: 'Male_Adult_11', gender: 'm' },
};
const POOL = Object.values(PEOPLE);
export const personFor = (agentId: string, slot: number) => { const p = PEOPLE[agentId] ?? POOL[slot % POOL.length]; return { url: asset(`people/${p.file}.glb`), gender: p.gender }; };
export const animsUrl = (g: 'f' | 'm') => asset(`people/anims_${g}.glb`);
export const KHR = (n: string) => asset(`khronos/${n}.glb`);
export function preloadCore() {
  for (const id of Object.keys(PEOPLE)) useGLTF.preload(personFor(id, 0).url);
  useGLTF.preload(animsUrl('f')); useGLTF.preload(animsUrl('m'));
}
