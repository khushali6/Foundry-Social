import * as THREE from 'three';

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d')!; draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function redraw(t: THREE.CanvasTexture, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const c = t.image as HTMLCanvasElement; const ctx = c.getContext('2d')!; ctx.clearRect(0, 0, c.width, c.height); draw(ctx, c.width, c.height); t.needsUpdate = true;
}
export function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lineH: number, maxLines: number) {
  const words = text.split(/\s+/); let line = ''; let n = 0;
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxW && line) { n++; if (n === maxLines) { ctx.fillText(`${line}…`, x, y); return; } ctx.fillText(line, x, y); y += lineH; line = words[i]; } else line = test;
  }
  if (line) ctx.fillText(line, x, y);
}
export function windowTexture(): THREE.CanvasTexture {
  const t = canvasTexture(128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#05050f'; ctx.fillRect(0, 0, w, h);
    for (let y = 6; y < h - 4; y += 10) for (let x = 6; x < w - 4; x += 10) { if (Math.random() < 0.42) { const pick = Math.random(); ctx.fillStyle = pick < 0.5 ? '#ffc98a' : pick < 0.8 ? '#8fb8ff' : '#d6a8ff'; ctx.globalAlpha = 0.45 + Math.random() * 0.5; ctx.fillRect(x, y, 6, 6); } }
    ctx.globalAlpha = 1;
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1); return t;
}
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const smooth = (t: THREE.CanvasTexture, repX = 1, repY = 1) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX, repY); t.anisotropy = 8; return t; };
/** Polished dark floor: deep navy tiles with faint violet seams and soft variation. */
export function floorTexture(repX = 5, repY = 5): THREE.CanvasTexture {
  const r = rnd(9);
  return smooth(canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#15172f'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const l = 15 + r() * 4; ctx.fillStyle = `hsl(236 34% ${l}%)`; ctx.fillRect(i * 64 + 1, j * 64 + 1, 62, 62); }
    const g = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.7); g.addColorStop(0, 'rgba(120,110,255,.10)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(150,120,255,.35)'; ctx.lineWidth = 1.5; ctx.strokeRect(0.75, 0.75, w - 1.5, h - 1.5); ctx.strokeStyle = 'rgba(0,217,255,.08)'; ctx.lineWidth = 1; for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(k * 64, 0); ctx.lineTo(k * 64, h); ctx.moveTo(0, k * 64); ctx.lineTo(w, k * 64); ctx.stroke(); }
  }), repX, repY);
}
export function panelTexture(repX = 6, repY = 2): THREE.CanvasTexture {
  return smooth(canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#1a1c3a'); g.addColorStop(1, '#0f1128'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(i * 64 + 62, 0, 2, h); ctx.fillStyle = 'rgba(160,150,255,.10)'; ctx.fillRect(i * 64, 0, 1, h); }
    ctx.fillStyle = 'rgba(160,150,255,.07)'; ctx.fillRect(0, h * 0.5, w, 1);
  }), repX, repY);
}
export function vendingTexture(): THREE.CanvasTexture {
  const r = rnd(3); const cols = ['#ff5c7a', '#ffb84d', '#2ee6a6', '#00d9ff', '#b34eff', '#762bff'];
  const t = canvasTexture(96, 192, (ctx) => {
    ctx.fillStyle = '#0a0d22'; ctx.fillRect(0, 0, 96, 192);
    for (let row = 0; row < 5; row++) { ctx.fillStyle = '#26304f'; ctx.fillRect(4, row * 36 + 32, 88, 3); for (let k = 0; k < 6; k++) { ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.beginPath(); ctx.roundRect(8 + k * 14, row * 36 + 8 + Math.floor(r() * 5), 10, 22, 3); ctx.fill(); } }
    ctx.fillStyle = 'rgba(180,220,255,.12)'; ctx.fillRect(0, 0, 28, 192);
  });
  t.anisotropy = 4; return t;
}
/** "FOUNDRY" neon: four-point sparkle plus wordmark. Redrawn once the web font is available. */
function drawNeon(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  const glow = (draw: () => void, color: string) => { ctx.shadowColor = color; ctx.shadowBlur = 40; ctx.fillStyle = color; draw(); ctx.shadowBlur = 12; draw(); };
  const cx = 170; const cy = h / 2;
  glow(() => { ctx.beginPath(); ctx.moveTo(cx, cy - 150); ctx.quadraticCurveTo(cx + 16, cy - 16, cx + 118, cy); ctx.quadraticCurveTo(cx + 16, cy + 16, cx, cy + 150); ctx.quadraticCurveTo(cx - 16, cy + 16, cx - 118, cy); ctx.quadraticCurveTo(cx - 16, cy - 16, cx, cy - 150); ctx.fill(); }, '#a56bff');
  ctx.font = '700 190px "Space Grotesk Variable", "Space Grotesk", Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '14px';
  glow(() => ctx.fillText('FOUNDRY', 340, cy + 6), '#5aa8ff');
  ctx.shadowBlur = 0; ctx.fillStyle = '#eaf2ff'; ctx.globalAlpha = 0.92; ctx.fillText('FOUNDRY', 340, cy + 6); ctx.globalAlpha = 1;
}
export function neonTexture(w = 1536, h = 460): THREE.CanvasTexture { const t = canvasTexture(w, h, drawNeon); t.anisotropy = 8; return t; }
export function redrawNeon(t: THREE.CanvasTexture) { redraw(t, drawNeon); }
export function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(16, 512, (ctx, w, h) => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0a0c2a'); g.addColorStop(0.4, '#1d1250'); g.addColorStop(0.7, '#4a1f8a'); g.addColorStop(0.88, '#b2399a'); g.addColorStop(1, '#ff8a6b'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); });
}
