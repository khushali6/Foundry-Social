#!/usr/bin/env node
/**
 * Dev-only asset build: converts Microsoft Rocketbox avatars and animation clips (MIT, https://github.com/microsoft/Microsoft-Rocketbox)
 * into meshopt-compressed GLBs for apps/web/public/assets/models/people.
 *
 * Files are read from the repository at a pinned commit through raw.githubusercontent.com and cached in ROCKETBOX_CACHE.
 * Conversion runs three.js' own FBXLoader / TGALoader / GLTFExporter inside headless Chromium (Playwright), then
 * gltf-transform applies meshopt compression in Node.
 *
 *   node scripts/assets/rocketbox-convert.cjs avatar Professions/Business_Female_01 out.glb [maxTexture]
 *   node scripts/assets/rocketbox-convert.cjs clips f out.glb clip1,clip2,...     (f|m; walk/run clips are made in-place)
 *
 * Requires (dev only, not app dependencies): playwright with a Chromium build, @gltf-transform/{core,extensions,functions}, meshoptimizer.
 */
const fs = require('fs'); const path = require('path'); const { execFileSync } = require('child_process');
const COMMIT = '0943055db6ec570bcef9f2c8b41c9e5467c808f9';
const RAW = `https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/${COMMIT}/`;
const CACHE = process.env.ROCKETBOX_CACHE || path.join(require('os').tmpdir(), 'rocketbox-cache');
const THREE_DIR = path.join(__dirname, '../../node_modules/three');
const TRAVEL = new Set(['walk_neutral_01', 'walk_fast_01']);

function fetchCached(rel) {
  const file = path.join(CACHE, rel); if (fs.existsSync(file)) return fs.readFileSync(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try { execFileSync('curl', ['-sfL', '-m', '180', '-o', file, RAW + rel.split('/').map(encodeURIComponent).join('/')]); } catch { try { fs.unlinkSync(file); } catch { /* none */ } return null; }
  return fs.readFileSync(file);
}

const PAGE = (job) => `<!doctype html><script type="importmap">{"imports":{"three":"http://rb.test/three/build/three.module.js","three/addons/":"http://rb.test/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'; import { TGALoader } from 'three/addons/loaders/TGALoader.js'; import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
const job = ${JSON.stringify(job)};
const tga = new TGALoader();
const base = (u) => decodeURIComponent(u.split(/[\\\\/]/).pop());
function loadFbx(url, texDir) {
  const m = new THREE.LoadingManager(); m.addHandler(/\\.tga$/i, new TGALoader(m));
  m.setURLModifier((u) => /\\.(tga|png|jpe?g|bmp)$/i.test(u) ? 'http://rb.test/raw/' + texDir + '/' + base(u) : u);
  const missing = []; m.onError = (u) => missing.push(base(u));
  const done = new Promise((res) => { m.onLoad = res; });
  return new FBXLoader(m).loadAsync(url).then(async (obj) => { await Promise.race([done, new Promise((r) => setTimeout(r, 240000))]); obj.userData.missing = missing; return obj; });
}
async function settle() {}
function imgCanvas(tex, max) {
  const img = tex.image; const w = img.width, h = img.height; const s = Math.min(1, max / Math.max(w, h));
  const src = document.createElement('canvas'); src.width = w; src.height = h; const sc = src.getContext('2d');
  if (!img || !img.width) throw new Error('texture not loaded: ' + (tex.name || '?'));
  if (img.data) { const id = sc.createImageData(w, h); const d = img.data; for (let i = 0; i < w * h * 4; i++) id.data[i] = d[i]; sc.putImageData(id, 0, 0); } else sc.drawImage(img, 0, 0);
  const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s); const cx = c.getContext('2d');
  if (img.data && tex.flipY !== false) { cx.translate(0, c.height); cx.scale(1, -1); }
  cx.drawImage(src, 0, 0, c.width, c.height); return c;
}
function toTexture(canvas, jpeg) { const t = new THREE.CanvasTexture(canvas); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.userData.mimeType = jpeg ? 'image/jpeg' : 'image/png'; return t; }
(async () => {
  const out = new THREE.Scene(); const info = {};
  if (job.kind === 'avatar') {
    const dir = 'Assets/Avatars/' + job.path; const leaf = job.path.split('/').pop();
    const a = await loadFbx('http://rb.test/raw/' + dir + '/Export/' + leaf + '.fbx', dir + '/Textures'); await settle(a);
    const drop = []; a.traverse((o) => { if (o.isLight || o.isCamera) drop.push(o); }); drop.forEach((o) => o.removeFromParent());
    let tris = 0; const mats = [];
    a.traverse((o) => { if (!o.isMesh) return; o.geometry.deleteAttribute('color'); tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      o.material = [].concat(o.material).map((p) => {
        const alpha = p.alphaMap || (p.transparent && p.map ? null : null);
        let map = null;
        if (p.map && p.map.image) { const c = imgCanvas(p.map, job.max); if (p.alphaMap && p.alphaMap.image) { const ac = imgCanvas(p.alphaMap, job.max); const x = c.getContext('2d'); const id = x.getImageData(0, 0, c.width, c.height); const ad = ac.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < id.data.length; i += 4) id.data[i + 3] = ad[i + 1]; x.putImageData(id, 0, 0); } map = toTexture(c, !p.alphaMap); }
        let normalMap = null; if (p.normalMap && p.normalMap.image) { normalMap = toTexture(imgCanvas(p.normalMap, job.max), true); normalMap.colorSpace = THREE.NoColorSpace; }
        const hasAlpha = !!(p.alphaMap && p.alphaMap.image);
        mats.push({ name: p.name, map: !!map, normal: !!normalMap, alpha: hasAlpha });
        return new THREE.MeshStandardMaterial({ name: p.name, map, normalMap, roughness: /hair/i.test(p.name) ? 0.55 : 0.78, metalness: 0, alphaTest: hasAlpha ? 0.45 : 0, side: hasAlpha ? THREE.DoubleSide : THREE.FrontSide, color: map ? 0xffffff : p.color });
      }); if (o.material.length === 1) o.material = o.material[0]; });
    a.animations = []; a.scale.setScalar(0.01); a.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(a); info.height = +(box.max.y - box.min.y).toFixed(3); info.missing = a.userData.missing; info.triangles = Math.round(tris); info.materials = mats;
    const bones = []; a.traverse((o) => { if (o.isBone) bones.push(o.name); }); info.bones = bones.length; info.boneNames = bones;
    out.add(a);
  } else {
    const clips = []; let skel = null;
    for (const c of job.clips) {
      const folder = job.travel.includes(c) ? 'all_animations_max_motextr_xy' : 'all_animations_max_motextr_static';
      const name = job.gender + '_' + c;
      const g = await loadFbx('http://rb.test/raw/Assets/Animations/' + folder + '/' + name + '.max.fbx', 'none');
      const take = g.animations[0]; if (!take) { info[c] = 'no animation'; continue; }
      const tracks = take.tracks.filter((t) => !t.name.endsWith('.scale'));
      if (job.travel.includes(c)) { const t = tracks.find((x) => /^Bip01\\.position$/.test(x.name)); if (t) { const v = t.values; const x0 = v[0], z0 = v[2]; for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; } } }
      clips.push(new THREE.AnimationClip(c, take.duration, tracks)); info[c] = +take.duration.toFixed(2);
      if (!skel) { skel = g; const drop = []; g.traverse((o) => { if (o.isMesh || o.isLight || o.isCamera) drop.push(o); }); drop.forEach((o) => o.removeFromParent()); }
    }
    skel.scale.setScalar(0.01); out.add(skel); out.animations = clips; info.clips = clips.length;
  }
  const glb = await new GLTFExporter().parseAsync(out, { binary: true, animations: out.animations || [], onlyVisible: false, maxTextureSize: job.max || 1024 });
  await fetch('http://rb.test/upload', { method: 'POST', body: glb }); window.__info = info; document.title = 'done';
})().catch((e) => { window.__err = String(e && e.stack || e); document.title = 'done'; });
</script>`;

async function convert(job, outFile) {
  const { chromium } = require('playwright');
  const b = await chromium.launch({ args: ['--no-sandbox'] }); const p = await b.newPage();
  p.on('pageerror', (e) => console.error('pageerror', e.message));
  let uploaded = null;
  await p.route('http://rb.test/**', async (r) => {
    const u = new URL(r.request().url());
    if (u.pathname === '/upload') { uploaded = r.request().postDataBuffer(); return r.fulfill({ status: 200, body: 'ok' }); }
    if (u.pathname === '/') return r.fulfill({ contentType: 'text/html', body: PAGE(job) });
    if (u.pathname.startsWith('/three/')) { const f = path.join(THREE_DIR, u.pathname.slice(7)); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: 'text/javascript' }) : r.fulfill({ status: 404, body: '' }); }
    if (u.pathname.startsWith('/raw/')) { const rel = decodeURIComponent(u.pathname.slice(5)); if (rel.includes('/none/')) return r.fulfill({ status: 404, body: '' }); const body = fetchCached(rel); return body ? r.fulfill({ body, contentType: 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' }); }
    r.fulfill({ status: 404, body: '' });
  });
  await p.goto('http://rb.test/'); await p.waitForFunction(() => document.title === 'done', null, { timeout: 15 * 60000 });
  const err = await p.evaluate(() => window.__err); if (err) { await b.close(); throw new Error(err); }
  const bytes = new Uint8Array(uploaded); const info = await p.evaluate(() => window.__info); await b.close();
  const { NodeIO } = require('@gltf-transform/core'); const { ALL_EXTENSIONS } = require('@gltf-transform/extensions'); const { dedup, prune, resample, meshopt, reorder } = require('@gltf-transform/functions'); const { MeshoptEncoder, MeshoptDecoder } = require('meshoptimizer');
  await MeshoptEncoder.ready; await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.readBinary(bytes);
  await doc.transform(dedup(), resample(), prune({ keepLeaves: true }), reorder({ encoder: MeshoptEncoder }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.mkdirSync(path.dirname(outFile), { recursive: true }); fs.writeFileSync(outFile, await io.writeBinary(doc));
  return { ...info, bytes: fs.statSync(outFile).size };
}

(async () => {
  const [kind, a, outFile, extra] = process.argv.slice(2);
  if (kind === 'avatar') console.log(JSON.stringify(await convert({ kind, path: a, max: Number(extra) || 1024 }, outFile)));
  else if (kind === 'clips') { const clips = extra.split(','); console.log(JSON.stringify(await convert({ kind, gender: a, clips, travel: clips.filter((c) => TRAVEL.has(c)) }, outFile))); }
  else { console.error('usage: avatar <Group/Name> <out.glb> [maxTexture] | clips <f|m> <out.glb> <clip,clip>'); process.exit(2); }
})().catch((e) => { console.error(e.message || e); process.exit(1); });
