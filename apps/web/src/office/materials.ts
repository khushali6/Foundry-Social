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
    for (let y = 6; y < h - 4; y += 10) for (let x = 6; x < w - 4; x += 10) { if (Math.random() < 0.55) { const pick = Math.random(); ctx.fillStyle = pick < 0.6 ? '#ffd9a0' : pick < 0.85 ? '#9fd8ff' : '#e9b8ff'; ctx.globalAlpha = 0.5 + Math.random() * 0.5; ctx.fillRect(x, y, 6, 6); } }
    ctx.globalAlpha = 1;
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
export function plankTexture(): THREE.CanvasTexture {
  const t = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#4a3326'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) { const y = (i * h) / 16; const l = 38 + Math.random() * 8; ctx.fillStyle = `hsl(22 32% ${l}%)`; ctx.fillRect(0, y + 1, w, h / 16 - 2); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, y, w, 2); for (let k = 0; k < 3; k++) { ctx.fillRect(Math.random() * w, y, 2, h / 16); } }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(6, 4); return t;
}
export function brickTexture(): THREE.CanvasTexture {
  const t = canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#26202e'; ctx.fillRect(0, 0, w, h);
    for (let r = 0; r < 12; r++) for (let c = 0; c < 6; c++) { const x = c * 44 + (r % 2 ? 22 : 0) - 22; ctx.fillStyle = `hsl(${268 + Math.random() * 14} ${12 + Math.random() * 10}% ${19 + Math.random() * 8}%)`; ctx.fillRect(x + 2, r * 21 + 2, 40, 17); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 2); return t;
}
export function neonTexture(text: string, color: string, w = 1024, h = 256): THREE.CanvasTexture {
  return canvasTexture(w, h, (ctx) => {
    ctx.clearRect(0, 0, w, h); ctx.font = `800 ${h * 0.62}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = color; ctx.shadowBlur = 38; ctx.fillStyle = color; ctx.fillText(text, w / 2 + 60, h / 2); ctx.shadowBlur = 16; ctx.fillStyle = '#fff'; ctx.fillText(text, w / 2 + 60, h / 2);
    ctx.shadowBlur = 24; ctx.fillStyle = color; ctx.translate(w / 2 - ctx.measureText(text).width / 2 - 20, h / 2); ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; const r = i % 2 ? 22 : 62; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); } ctx.closePath(); ctx.fill();
  });
}
export function skyTexture(): THREE.CanvasTexture {
  return canvasTexture(16, 512, (ctx, w, h) => { const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#07051a'); g.addColorStop(0.45, '#1a0f3d'); g.addColorStop(0.72, '#4a1d6e'); g.addColorStop(0.9, '#c2417a'); g.addColorStop(1, '#f59e6b'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h); });
}
