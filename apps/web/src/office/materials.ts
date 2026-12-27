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
/** Light oak plank floor: staggered boards with soft grain and fine joints (one tile is 2.4 m square). */
export function floorTexture(repX = 5, repY = 5): THREE.CanvasTexture {
  const r = rnd(9);
  return smooth(canvasTexture(1024, 1024, (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#6e5a44'; ctx.fillRect(0, 0, w, h); // joint colour shows through the 2px gaps
    const rows = 8; const rh = h / rows;
    for (let row = 0; row < rows; row++) {
      let x = -r() * 400; const y = row * rh;
      while (x < w) {
        const len = 300 + r() * 360; const hue = 31 + r() * 6; const sat = 30 + r() * 10; const lit = 63 + r() * 8;
        ctx.fillStyle = `hsl(${hue} ${sat}% ${lit}%)`; ctx.fillRect(x + 1, y + 1, len - 2, rh - 2);
        if (x < 0) { ctx.fillRect(x + w + 1, y + 1, len - 2, rh - 2); } // wrap the first board so the tile repeats cleanly
        for (let k = 0; k < 14; k++) { // grain
          ctx.strokeStyle = `rgba(${96 + r() * 30},${70 + r() * 20},${44 + r() * 16},${0.06 + r() * 0.1})`; ctx.lineWidth = 0.6 + r() * 1.6;
          const gy = y + 4 + r() * (rh - 8); ctx.beginPath(); ctx.moveTo(x + 2, gy);
          for (let t = 0; t <= 6; t++) ctx.lineTo(x + 2 + ((len - 4) * t) / 6, gy + Math.sin(t * 1.3 + r() * 2) * (1 + r() * 3));
          ctx.stroke();
        }
        x += len;
      }
    }
    for (let i = 0; i < 7000; i++) { ctx.fillStyle = r() > 0.5 ? 'rgba(255,248,236,.04)' : 'rgba(60,40,20,.04)'; ctx.fillRect(r() * w, r() * h, 1.5, 1.5); }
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
/** The Ovelle mark image for the wall sign (a browser image; absent in tests). */
const markImg: HTMLImageElement | null = typeof Image === 'undefined' ? null : Object.assign(new Image(), { src: '/brand/ovelle-256.png' });
/** Resolves once the mark image can be drawn (or failed to load). */
export const markReady: Promise<void> = markImg && typeof markImg.decode === 'function' ? markImg.decode().catch(() => undefined) : Promise.resolve();
/** Wall wordmark: the Ovelle mark plus "Ovelle" in flat navy ink (no glow). Redrawn once the web font and the mark image are available. */
function drawNeon(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.clearRect(0, 0, w, h);
  const cy = h / 2; const s = 300;
  if (markImg?.complete && markImg.naturalWidth > 0) ctx.drawImage(markImg, 20, cy - s / 2, s, s);
  ctx.fillStyle = '#0f1f35'; ctx.font = '600 230px "Inter Tight Variable", Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  ctx.fillText('Ovelle', 340, cy + 6);
}
export function neonTexture(w = 1536, h = 460): THREE.CanvasTexture { const t = canvasTexture(w, h, drawNeon); t.anisotropy = 8; return t; }
export function redrawNeon(t: THREE.CanvasTexture) { redraw(t, drawNeon); }
export function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(16, 512, (ctx, w, h) => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#2c64b8'); g.addColorStop(0.35, '#6aa0e0'); g.addColorStop(0.62, '#f4c79a'); g.addColorStop(0.82, '#ff9d6e'); g.addColorStop(1, '#ffb27a'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); });
}

/** Flat daytime panorama in the design-system palette: cream sky, gold sun, pastel hills and a pale low-rise town. Drawn once (seeded, deterministic). */
