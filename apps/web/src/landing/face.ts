/**
 * Faces for the landing page's Rocketbox team: eye contact, a smile and blinks, all on top of whatever clip is playing.
 *
 * The bodies carry facial bones (eyes, lids, mouth corners, cheeks). Everything here is an offset on top of the clip,
 * reapplied after each mixer update. Only some clips have tracks for these bones, so a bone the mixer did not rewrite
 * this frame still holds last frame's offset: each bone remembers what it was set to and what was added, and the
 * offset is taken back off before the new one goes on. Without that the offsets pile up frame after frame.
 *
 * Directions are measured once, in the bind pose, where the body faces +Z with its head upright. A bone's own forward
 * axis and its parent's "up" and "outward" axes are rigid with the head, so they stay valid however the clip moves it.
 */
import * as THREE from 'three';

interface Nudge {
  bone: THREE.Object3D; /** offset for a full smile, in the parent's local units */ smile: THREE.Vector3; /** offset for closed lids */ blink: THREE.Vector3;
  /** the offset added last frame, and the position it left the bone at */ off: THREE.Vector3; post?: THREE.Vector3;
}
interface Aim { bone: THREE.Object3D; fwd: THREE.Vector3; /** rotation before and after last frame's look */ pre?: THREE.Quaternion; post?: THREE.Quaternion }

export interface Face {
  head?: Aim; neck?: Aim; eyes: Aim[]; nudges: Nudge[];
  /** 0 = neutral, 1 = full smile */ smile: number; smileGoal: number;
  blink: number; nextBlink: number; blinkT: number;
}

const Z = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** Measure the rig. Call on the model before it is parented under anything that rotates it. */
export function rigFace(model: THREE.Object3D): Face {
  model.updateMatrixWorld(true);
  const q = new THREE.Quaternion(); const v = new THREE.Vector3();
  const get = (n: string) => model.getObjectByName(n) ?? undefined;
  const aim = (n: string): Aim | undefined => { const b = get(n); if (!b) return undefined; b.getWorldQuaternion(q); return { bone: b, fwd: Z.clone().applyQuaternion(q.invert()) }; };
  const world = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());
  /** a world-space offset (metres) expressed in the bone's parent space, scale included */
  const local = (b: THREE.Object3D, w: THREE.Vector3) => w.clone().applyMatrix3(new THREE.Matrix3().setFromMatrix4(b.parent!.matrixWorld.clone().invert()));

  const face: Face = { head: aim('Bip01_Head'), neck: aim('Bip01_Neck'), eyes: [aim('Bip01_LEye'), aim('Bip01_REye')].filter(Boolean) as Aim[], nudges: [], smile: 0.4, smileGoal: 0.6, blink: 0, nextBlink: 1 + Math.random() * 3, blinkT: -1 };

  const lc = get('Bip01_LMouthCorner'), rc = get('Bip01_RMouthCorner');
  if (!lc || !rc) return face;
  const mid = world(lc).add(world(rc)).multiplyScalar(0.5);
  const fwd = face.head ? face.head.fwd.clone().applyQuaternion(face.head.bone.getWorldQuaternion(q)).setY(0).normalize() : Z.clone();
  const out = (b: THREE.Object3D) => world(b).sub(mid).setY(0).normalize();
  const add = (name: string, w: (b: THREE.Object3D) => THREE.Vector3, blink?: THREE.Vector3) => {
    const b = get(name); if (!b) return;
    face.nudges.push({ bone: b, smile: local(b, w(b)), blink: blink ? local(b, blink) : new THREE.Vector3(), off: new THREE.Vector3() });
  };
  // corners up, a touch outward and back; the lower lip's sides follow; cheeks lift; the lower lids rise (the eyes smile too)
  for (const n of ['Bip01_LMouthCorner', 'Bip01_RMouthCorner']) add(n, (b) => v.copy(UP).multiplyScalar(0.0088).addScaledVector(out(b), 0.0046).addScaledVector(fwd, -0.0022).clone());
  for (const n of ['Bip01_LMouthBottom', 'Bip01_RMouthBottom']) add(n, (b) => v.copy(UP).multiplyScalar(0.0032).addScaledVector(out(b), 0.0022).clone());
  add('Bip01_MUpperLip', () => v.copy(UP).multiplyScalar(0.0008).clone());
  for (const n of ['Bip01_LCheek', 'Bip01_RCheek']) add(n, (b) => v.copy(UP).multiplyScalar(0.005).addScaledVector(out(b), 0.0008).clone());
  // brows lift a little: open, friendly attention
  for (const n of ['Bip01_LOuterEyebrow', 'Bip01_ROuterEyebrow', 'Bip01_LInnerEyebrow', 'Bip01_RInnerEyebrow', 'Bip01_MMiddleEyebrow']) add(n, () => v.copy(UP).multiplyScalar(0.0014).clone());
  for (const s of ['L', 'R']) {
    const top = get(`Bip01_${s}EyeBlinkTop`), bot = get(`Bip01_${s}EyeBlinkBottom`); if (!top || !bot) continue;
    const gap = world(bot).sub(world(top)); // top → bottom
    add(`Bip01_${s}EyeBlinkBottom`, () => v.copy(UP).multiplyScalar(0.0016).clone(), gap.clone().multiplyScalar(-0.12));
    add(`Bip01_${s}EyeBlinkTop`, () => new THREE.Vector3(), gap.clone().multiplyScalar(0.86));
  }
  return face;
}

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qp = new THREE.Quaternion();
const va = new THREE.Vector3(), vb = new THREE.Vector3(), id = new THREE.Quaternion();

/** Turn a bone so its forward axis points at `target`, by at most `max` radians and with weight `w` (0..1). */
function look(a: Aim, target: THREE.Vector3, max: number, w: number) {
  const b = a.bone; b.updateWorldMatrix(true, false);
  b.getWorldQuaternion(qa); const cur = va.copy(a.fwd).applyQuaternion(qa);
  const want = vb.copy(target).sub(b.getWorldPosition(new THREE.Vector3())).normalize();
  const ang = cur.angleTo(want); if (ang < 1e-4) return;
  qb.setFromUnitVectors(cur, want);
  const k = Math.min(1, max / ang) * w; qb.copy(id).slerp(qb, k); // clamp, then weight
  qb.multiply(qa); // new world rotation
  b.parent!.getWorldQuaternion(qp); b.quaternion.copy(qp.invert().multiply(qb));
}

/**
 * Apply the face after the mixer has posed the body. `target` is where they look (the camera, nudged toward the pointer);
 * `attention` is how fully they turn their head to it (eyes always follow). `dt` 0 holds the current blink and smile.
 */
export function poseFace(f: Face, target: THREE.Vector3, attention: number, dt: number) {
  const aims = [f.neck, f.head, ...f.eyes].filter(Boolean) as Aim[];
  // a bone still at last frame's result was not rewritten by the clip: put back the clip's rotation first
  for (const a of aims) if (a.pre && a.post && a.bone.quaternion.equals(a.post)) a.bone.quaternion.copy(a.pre);
  for (const n of f.nudges) if (n.post && n.bone.position.equals(n.post)) n.bone.position.sub(n.off);
  for (const a of aims) (a.pre ??= new THREE.Quaternion()).copy(a.bone.quaternion);

  if (f.neck) look(f.neck, target, 0.28, attention * 0.45);
  if (f.head) look(f.head, target, 0.6, attention * 0.85);
  for (const e of f.eyes) look(e, target, 0.38, 1);
  for (const a of aims) (a.post ??= new THREE.Quaternion()).copy(a.bone.quaternion);

  // smile eases toward its goal; blinks come every 2–6 s and take about a sixth of a second
  f.smile += (f.smileGoal - f.smile) * Math.min(1, dt * 2.2);
  if (dt > 0) {
    if (f.blinkT < 0) { f.nextBlink -= dt; if (f.nextBlink <= 0) f.blinkT = 0; }
    else { f.blinkT += dt; const t = f.blinkT; f.blink = t < 0.07 ? t / 0.07 : Math.max(0, 1 - (t - 0.07) / 0.11); if (t > 0.18) { f.blinkT = -1; f.blink = 0; f.nextBlink = 2 + Math.random() * 4; } }
  }
  for (const n of f.nudges) {
    n.off.copy(n.smile).multiplyScalar(f.smile).addScaledVector(n.blink, f.blink);
    n.bone.position.add(n.off);
    (n.post ??= new THREE.Vector3()).copy(n.bone.position);
  }
}
