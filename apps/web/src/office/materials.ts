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
  const r = rnd(3); const cols = ['#ff3b09', '#ffba09', '#00e9a7', '#add3e5', '#e3c7de', '#505cf9'];
  const t = canvasTexture(96, 192, (ctx) => {
    ctx.fillStyle = '#0a0d22'; ctx.fillRect(0, 0, 96, 192);
    for (let row = 0; row < 5; row++) { ctx.fillStyle = '#26304f'; ctx.fillRect(4, row * 36 + 32, 88, 3); for (let k = 0; k < 6; k++) { ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.beginPath(); ctx.roundRect(8 + k * 14, row * 36 + 8 + Math.floor(r() * 5), 10, 22, 3); ctx.fill(); } }
    ctx.fillStyle = 'rgba(180,220,255,.12)'; ctx.fillRect(0, 0, 28, 192);
  });
  t.anisotropy = 4; return t;
}
/** Wall wordmark: the Ovelle mark (four arcs of an O, the gold one stepping forward) plus "Ovelle", flat ink (no glow). Redrawn once the web font is available. */
function drawNeon(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  const cx = 170; const cy = h / 2; const k = 16.5; // 24-unit mark scaled to the wall
  const rot = (-14 * Math.PI) / 180; const gap = (15 * Math.PI) / 180; const q = Math.PI / 2;
  ctx.lineWidth = 2.8 * k; ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const lift = i === 0 ? 1.5 * k : 0; ctx.strokeStyle = i === 0 ? '#ffba09' : '#1a1a1a';
    ctx.beginPath(); ctx.ellipse(cx + lift, cy - lift, 6.2 * k, 8.3 * k, rot, -q + i * q + gap, i * q - gap); ctx.stroke();
  }
  ctx.fillStyle = '#1a1a1a'; ctx.font = '700 230px "Plus Jakarta Sans Variable", Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillText('Ovelle', 340, cy + 6);
}
export function neonTexture(w = 1536, h = 460): THREE.CanvasTexture { const t = canvasTexture(w, h, drawNeon); t.anisotropy = 8; return t; }
export function redrawNeon(t: THREE.CanvasTexture) { redraw(t, drawNeon); }
export function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(16, 512, (ctx, w, h) => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#2c64b8'); g.addColorStop(0.35, '#6aa0e0'); g.addColorStop(0.62, '#f4c79a'); g.addColorStop(0.82, '#ff9d6e'); g.addColorStop(1, '#ffb27a'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); });
}

/** Flat daytime panorama in the design-system palette: cream sky, gold sun, pastel hills and a pale low-rise town. Drawn once (seeded, deterministic). */
function drawBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number) {
    const hz = H * 0.56;
    ctx.fillStyle = '#f0f0ec'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#ffba09'; ctx.beginPath(); ctx.arc(W * 0.72, hz - 260, 90, 0, Math.PI * 2); ctx.fill();
    const cloud = (x: number, y: number, s: number) => { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(x, y, 220 * s, 46 * s, 23 * s); ctx.fill(); ctx.beginPath(); ctx.roundRect(x + 50 * s, y - 26 * s, 120 * s, 46 * s, 23 * s); ctx.fill(); };
    cloud(W * 0.12, hz - 330, 1); cloud(W * 0.46, hz - 220, 0.8); cloud(W * 0.84, hz - 380, 0.7);
    const hills = (base: number, amp: number, col: string, seed: number) => {
      const rr = rnd(seed); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(-60, H); let x = -60; ctx.lineTo(x, base);
      while (x < W + 100) { const nx = x + 260 + rr() * 260; const peak = base - amp * (0.4 + rr() * 0.6); ctx.quadraticCurveTo((x + nx) / 2, peak, nx, base); x = nx; }
      ctx.lineTo(W + 100, H); ctx.fill();
    };
    hills(hz + 30, 220, '#e3c7de', 5); hills(hz + 80, 160, '#add3e5', 9); hills(hz + 130, 110, '#c9f5e6', 13);
    const town = (base: number, minH: number, maxH: number, cols: string[], seed: number) => {
      const cr = rnd(seed); let x = -20; while (x < W + 20) { const w = 50 + cr() * 80; const h = minH + cr() * (maxH - minH); ctx.fillStyle = cols[Math.floor(cr() * cols.length)];
        ctx.beginPath(); ctx.roundRect(x, base - h, w, h + 400, [10, 10, 0, 0]); ctx.fill();
        ctx.fillStyle = 'rgba(26,26,26,.10)'; for (let wy = base - h + 16; wy < base - 10; wy += 22) for (let wx = x + 10; wx < x + w - 14; wx += 18) ctx.fillRect(wx, wy, 8, 10);
        x += w + 10 + cr() * 18; }
    };
    town(hz + 230, 70, 200, ['#f7f7f3', '#ffffff', '#eaeae6'], 31); town(hz + 320, 50, 140, ['#ffffff', '#f7f7f3', '#d4d4d0'], 35);
    ctx.fillStyle = '#eaeae6'; ctx.fillRect(0, hz + 320, W, H);
}
/** The daytime panorama as a JPEG data URL, used as the CSS backdrop behind the transparent 3D canvas (no per-frame cost, no parallax). */
export function backdropUrl(): string { const c = document.createElement('canvas'); c.width = 2048; c.height = 1152; drawBackdrop(c.getContext('2d')!, c.width, c.height); return c.toDataURL('image/jpeg', 0.92); }
