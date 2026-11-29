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
const px = (t: THREE.CanvasTexture) => { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.anisotropy = 1; return t; };
const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** Warm wooden planks, hand-pixelled: 8 planks per tile, light/dark variation, dark seams and knots. */
export function plankTexture(repX = 6, repY = 5): THREE.CanvasTexture {
  const r = rnd(11);
  const t = canvasTexture(64, 64, (ctx) => {
    for (let i = 0; i < 8; i++) {
      const y = i * 8; const l = 31 + Math.floor(r() * 3) * 3.5; ctx.fillStyle = `hsl(${24 + Math.floor(r() * 3) * 2} 52% ${l}%)`; ctx.fillRect(0, y, 64, 8);
      ctx.fillStyle = `hsl(24 45% ${l - 8}%)`; ctx.fillRect(0, y + 7, 64, 1); ctx.fillStyle = `hsl(26 55% ${l + 7}%)`; ctx.fillRect(0, y, 64, 1);
      const cut = Math.floor(r() * 56) + 4; ctx.fillStyle = `hsl(22 40% ${l - 14}%)`; ctx.fillRect(cut, y, 1, 8);
      for (let k = 0; k < 4; k++) { ctx.fillStyle = `hsl(24 45% ${l - 5}%)`; ctx.fillRect(Math.floor(r() * 60), y + 2 + Math.floor(r() * 4), 3 + Math.floor(r() * 4), 1); }
    }
  });
  px(t); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX, repY); return t;
}
export function brickTexture(repX = 5, repY = 2): THREE.CanvasTexture {
  const r = rnd(5);
  const t = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#17121f'; ctx.fillRect(0, 0, 64, 64);
    for (let row = 0; row < 8; row++) for (let c = 0; c < 4; c++) { const x = c * 16 + (row % 2 ? 8 : 0) - 8; const l = 20 + Math.floor(r() * 4) * 2.5; ctx.fillStyle = `hsl(${262 + Math.floor(r() * 3) * 5} 14% ${l}%)`; ctx.fillRect(x + 1, row * 8 + 1, 14, 6); ctx.fillStyle = `hsl(265 14% ${l + 6}%)`; ctx.fillRect(x + 1, row * 8 + 1, 14, 1); }
  });
  px(t); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repX, repY); return t;
}
export function rugTexture(base: string, edge: string): THREE.CanvasTexture {
  const t = canvasTexture(32, 32, (ctx) => {
    ctx.fillStyle = edge; ctx.fillRect(0, 0, 32, 32); ctx.fillStyle = base; ctx.fillRect(2, 2, 28, 28); ctx.fillStyle = edge; ctx.fillRect(4, 4, 24, 1); ctx.fillRect(4, 27, 24, 1); ctx.fillRect(4, 4, 1, 24); ctx.fillRect(27, 4, 1, 24);
    ctx.fillStyle = 'rgba(255,255,255,.07)'; for (let y = 6; y < 26; y += 2) for (let x = 6 + (y % 4); x < 26; x += 4) ctx.fillRect(x, y, 1, 1);
  });
  return px(t);
}
export function vendingTexture(): THREE.CanvasTexture {
  const r = rnd(3); const cols = ['#ff5c7a', '#fbbf24', '#34d399', '#60a5fa', '#c084fc', '#fb923c'];
  const t = canvasTexture(48, 96, (ctx) => {
    ctx.fillStyle = '#0c1226'; ctx.fillRect(0, 0, 48, 96);
    for (let row = 0; row < 5; row++) { ctx.fillStyle = '#26304f'; ctx.fillRect(2, row * 18 + 16, 44, 2); for (let k = 0; k < 6; k++) { ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.fillRect(4 + k * 7, row * 18 + 4 + Math.floor(r() * 3), 5, 11); } }
    ctx.fillStyle = 'rgba(180,220,255,.14)'; ctx.fillRect(0, 0, 14, 96);
  });
  return px(t);
}
/** "Foundry Social" neon: four-point sparkle plus two-line wordmark (the product / workspace name). */
export function neonTexture(w = 1024, h = 384): THREE.CanvasTexture {
  return canvasTexture(w, h, (ctx) => {
    ctx.clearRect(0, 0, w, h);
    const glow = (draw: () => void, color: string) => { ctx.shadowColor = color; ctx.shadowBlur = 44; ctx.fillStyle = color; draw(); ctx.shadowBlur = 14; draw(); };
    glow(() => { ctx.beginPath(); const cx = 150; const cy = h / 2; ctx.moveTo(cx, cy - 130); ctx.quadraticCurveTo(cx + 14, cy - 14, cx + 100, cy); ctx.quadraticCurveTo(cx + 14, cy + 14, cx, cy + 130); ctx.quadraticCurveTo(cx - 14, cy + 14, cx - 100, cy); ctx.quadraticCurveTo(cx - 14, cy - 14, cx, cy - 130); ctx.fill(); }, '#a78bfa');
    ctx.font = '800 150px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    glow(() => { ctx.fillText('Foundry', 300, h / 2 - 78); ctx.fillText('Social', 300, h / 2 + 78); }, '#60a5fa');
    ctx.shadowBlur = 0; ctx.fillStyle = '#e8f1ff'; ctx.globalAlpha = 0.9; ctx.fillText('Foundry', 300, h / 2 - 78); ctx.fillText('Social', 300, h / 2 + 78); ctx.globalAlpha = 1;
  });
}
export function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(16, 512, (ctx, w, h) => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#07051a'); g.addColorStop(0.45, '#1a0f3d'); g.addColorStop(0.72, '#4a1d6e'); g.addColorStop(0.9, '#c2417a'); g.addColorStop(1, '#f59e6b'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); });
}
