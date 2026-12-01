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
    const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#9fb6da'); g.addColorStop(1, '#6f89b6'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let y = 6; y < h - 4; y += 10) for (let x = 6; x < w - 4; x += 10) { const pick = Math.random(); ctx.fillStyle = pick < 0.18 ? '#ffe2b8' : pick < 0.6 ? '#bcd0ee' : '#5d7aa8'; ctx.globalAlpha = 0.55 + Math.random() * 0.4; ctx.fillRect(x, y, 6, 6); }
    ctx.globalAlpha = 1;
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 6); return t;
}
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const smooth = (t: THREE.CanvasTexture, repX = 1, repY = 1) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX, repY); t.anisotropy = 8; return t; };
/** Polished dark floor: deep navy tiles with faint violet seams and soft variation. */
/** Warm honed stone floor: large-format slabs with soft veining and fine grout lines (colour + roughness). */
export function floorTexture(repX = 5, repY = 5): THREE.CanvasTexture {
  const r = rnd(9);
  return smooth(canvasTexture(1024, 1024, (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#b9ab98'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { const l = 54 + r() * 5; ctx.fillStyle = `hsl(${28 + r() * 6} ${12 + r() * 5}% ${l}%)`; ctx.fillRect(i * 512 + 2, j * 512 + 2, 508, 508); }
    for (let k = 0; k < 26; k++) { ctx.strokeStyle = `rgba(${120 + r() * 40},${105 + r() * 30},${90 + r() * 25},${0.08 + r() * 0.12})`; ctx.lineWidth = 0.8 + r() * 2.2; ctx.beginPath(); let x = r() * w; let y = r() * h; ctx.moveTo(x, y); for (let s = 0; s < 30; s++) { x += (r() - 0.35) * 40; y += (r() - 0.5) * 26; ctx.lineTo(x, y); } ctx.stroke(); }
    for (let i = 0; i < 9000; i++) { ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,.035)' : 'rgba(60,45,30,.04)'; ctx.fillRect(r() * w, r() * h, 1.5, 1.5); }
    ctx.fillStyle = 'rgba(70,58,46,.55)'; ctx.fillRect(0, 0, w, 3); ctx.fillRect(0, 0, 3, h); ctx.fillRect(0, 511, w, 2); ctx.fillRect(511, 0, 2, h);
  }), repX, repY);
}
export function panelTexture(repX = 6, repY = 2): THREE.CanvasTexture {
  return smooth(canvasTexture(256, 256, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#7a5640'); g.addColorStop(1, '#5a3d2c'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.fillRect(i * 64 + 62, 0, 2, h); ctx.fillStyle = 'rgba(255,220,180,.12)'; ctx.fillRect(i * 64, 0, 1, h); }
    ctx.fillStyle = 'rgba(0,0,0,.12)'; for (let k = 0; k < 40; k++) ctx.fillRect((k * 53) % w, (k * 97) % h, 1, 18);
  }), repX, repY);
}
export function vendingTexture(): THREE.CanvasTexture {
  const r = rnd(3); const cols = ['#ff5c7a', '#ffb84d', '#2ee6a6', '#4fd8e8', '#ffb36b', '#5aa8ff'];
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
  glow(() => { ctx.beginPath(); ctx.moveTo(cx, cy - 150); ctx.quadraticCurveTo(cx + 16, cy - 16, cx + 118, cy); ctx.quadraticCurveTo(cx + 16, cy + 16, cx, cy + 150); ctx.quadraticCurveTo(cx - 16, cy + 16, cx - 118, cy); ctx.quadraticCurveTo(cx - 16, cy - 16, cx, cy - 150); ctx.fill(); }, '#cfe0ff');
  ctx.font = '400 250px "Instrument Serif", Georgia, serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  glow(() => ctx.fillText('Foundry', 340, cy + 6), '#bcd8ff');
  ctx.shadowBlur = 0; ctx.fillStyle = '#ffffff'; ctx.globalAlpha = 0.95; ctx.fillText('Foundry', 340, cy + 6); ctx.globalAlpha = 1;
}
export function neonTexture(w = 1536, h = 460): THREE.CanvasTexture { const t = canvasTexture(w, h, drawNeon); t.anisotropy = 8; return t; }
export function redrawNeon(t: THREE.CanvasTexture) { redraw(t, drawNeon); }
export function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(16, 512, (ctx, w, h) => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#2c64b8'); g.addColorStop(0.35, '#6aa0e0'); g.addColorStop(0.62, '#f4c79a'); g.addColorStop(0.82, '#ff9d6e'); g.addColorStop(1, '#ffb27a'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); });
}

/** Painted dusk panorama: warm sky, sun glow, clouds, snow-capped range and a layered lit skyline. Drawn once on a canvas (seeded, deterministic). */
function drawBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const r = rnd(21);
    const hz = H * 0.52;
    let g = ctx.createLinearGradient(0, 0, 0, hz); g.addColorStop(0, '#2b63b8'); g.addColorStop(0.38, '#5b98de'); g.addColorStop(0.72, '#f0c392'); g.addColorStop(1, '#ff9f6c'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const sun = ctx.createRadialGradient(W * 0.7, hz - 30, 10, W * 0.7, hz - 30, 520); sun.addColorStop(0, 'rgba(255,240,200,.95)'); sun.addColorStop(0.25, 'rgba(255,200,140,.55)'); sun.addColorStop(1, 'rgba(255,170,110,0)'); ctx.fillStyle = sun; ctx.fillRect(0, 0, W, H);
    ctx.shadowColor = 'rgba(255,230,210,.8)'; ctx.shadowBlur = 40; for (let i = 0; i < 16; i++) { const x = r() * W; const y = hz * (0.25 + r() * 0.55); ctx.fillStyle = `rgba(255,${230 + Math.floor(r() * 20)},${215 + Math.floor(r() * 30)},${0.25 + r() * 0.3})`; for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.ellipse(x + k * 50, y + (k % 2) * 10, 90 + r() * 70, 18 + r() * 12, 0, 0, 7); ctx.fill(); } } ctx.shadowBlur = 0;
    const range = (base: number, amp: number, col: string, snow: boolean, seed: number) => {
      const rr = rnd(seed); const pts: [number, number][] = []; let x = -50; while (x < W + 100) { pts.push([x, base - amp * (0.25 + rr() * 0.75)]); x += 90 + rr() * 150; }
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-60, H); pts.forEach(([px, py]) => ctx.lineTo(px, py)); ctx.lineTo(W + 100, H); ctx.fill();
      if (snow) pts.forEach(([px, py]) => { if (py < base - amp * 0.55) { ctx.fillStyle = '#f6f9ff'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - 52, py + 62); ctx.lineTo(px - 18, py + 52); ctx.lineTo(px, py + 72); ctx.lineTo(px + 24, py + 50); ctx.lineTo(px + 58, py + 66); ctx.closePath(); ctx.fill(); ctx.fillStyle = 'rgba(255,190,150,.35)'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + 58, py + 66); ctx.lineTo(px + 24, py + 50); ctx.closePath(); ctx.fill(); } });
    };
    range(hz + 40, 330, '#9fb2d6', true, 5); range(hz + 70, 230, '#7d96c4', true, 9); range(hz + 110, 150, '#5f7bad', false, 13);
    const haze = ctx.createLinearGradient(0, hz - 80, 0, hz + 160); haze.addColorStop(0, 'rgba(255,190,140,0)'); haze.addColorStop(0.5, 'rgba(255,205,160,.55)'); haze.addColorStop(1, 'rgba(255,205,160,0)'); ctx.fillStyle = haze; ctx.fillRect(0, hz - 80, W, 240);
    const city = (base: number, minH: number, maxH: number, col: string, win: number, seed: number, wcol: string) => {
      const cr = rnd(seed); let x = -20; while (x < W + 20) { const w = 40 + cr() * 70; const h = minH + cr() * (maxH - minH) * (cr() < 0.12 ? 1.8 : 1); ctx.fillStyle = col; ctx.fillRect(x, base - h, w, h + 300);
        if (h > maxH * 1.1) { ctx.fillRect(x + w / 2 - 2, base - h - 50, 4, 50); }
        ctx.fillStyle = wcol; for (let wy = base - h + 12; wy < base - 6; wy += 16) for (let wx = x + 7; wx < x + w - 8; wx += 12) if (cr() < win) ctx.fillRect(wx, wy, 5, 8); x += w + 4 + cr() * 14; }
    };
    city(hz + 150, 80, 220, 'rgba(112,134,184,.9)', 0.18, 31, 'rgba(255,224,180,.55)'); city(hz + 215, 90, 280, '#40588b', 0.3, 33, 'rgba(255,214,150,.8)'); city(hz + 300, 60, 170, '#2d4272', 0.34, 35, 'rgba(255,205,130,.9)');
    const low = ctx.createLinearGradient(0, hz + 260, 0, H); low.addColorStop(0, 'rgba(45,66,114,0)'); low.addColorStop(1, 'rgba(30,48,88,.95)'); ctx.fillStyle = low; ctx.fillRect(0, hz + 260, W, H);
}
/** The dusk panorama as a JPEG data URL, used as the CSS backdrop behind the transparent 3D canvas (no per-frame cost, no parallax). */
export function backdropUrl(): string { const c = document.createElement('canvas'); c.width = 2048; c.height = 1152; drawBackdrop(c.getContext('2d')!, c.width, c.height); return c.toDataURL('image/jpeg', 0.92); }
