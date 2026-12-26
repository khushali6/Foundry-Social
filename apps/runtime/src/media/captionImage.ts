/**
 * Caption images without any FFmpeg text filter. Slim FFmpeg builds (Homebrew's on a Mac, live test) have neither `subtitles`
 * (libass) nor `drawtext` (freetype), so captions were silently left out. Here a caption is drawn into a PNG from a system TrueType
 * font (Arial Bold on a Mac, DejaVu on Linux) and laid over the video with `overlay`, which every FFmpeg build has.
 * Only TrueType outlines (glyf) are read: .ttf files and the first font of a .ttc. CFF fonts (.otf "OTTO") are not supported.
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

type Pt = { x: number; y: number; on: boolean };
export interface TtFont { unitsPerEm: number; ascender: number; descender: number; glyphOf(cp: number): number; advance(g: number): number; contours(g: number): Pt[][] }

/** Read a TrueType font, or null if the file is missing or not a TrueType-outline font. */
export function loadFont(file: string): TtFont | null {
  let b: Buffer; try { b = fs.readFileSync(file); } catch { return null; }
  try {
    let off = 0;
    if (b.toString('latin1', 0, 4) === 'ttcf') off = b.readUInt32BE(12);
    const ver = b.readUInt32BE(off); if (ver !== 0x00010000 && b.toString('latin1', off, off + 4) !== 'true') return null;
    const tables = new Map<string, number>();
    for (let k = 0, n = b.readUInt16BE(off + 4); k < n; k++) { const r = off + 12 + k * 16; tables.set(b.toString('latin1', r, r + 4), b.readUInt32BE(r + 8)); }
    const T = (t: string) => { const v = tables.get(t); if (v == null) throw new Error(`no ${t}`); return v; };
    const head = T('head'), maxp = T('maxp'), hhea = T('hhea'), hmtx = T('hmtx'), loca = T('loca'), glyf = T('glyf'), cmap = T('cmap');
    const unitsPerEm = b.readUInt16BE(head + 18); const longLoca = b.readInt16BE(head + 50) === 1;
    const numGlyphs = b.readUInt16BE(maxp + 4); const nh = b.readUInt16BE(hhea + 34);
    const at = (g: number) => (longLoca ? b.readUInt32BE(loca + g * 4) : b.readUInt16BE(loca + g * 2) * 2);
    // cmap: a Unicode subtable, format 12 (full range) or 4 (BMP).
    let sub = -1; let fmt = 0;
    for (let k = 0, n = b.readUInt16BE(cmap + 2); k < n; k++) {
      const r = cmap + 4 + k * 8; const pid = b.readUInt16BE(r), eid = b.readUInt16BE(r + 2); const o = cmap + b.readUInt32BE(r + 4); const f = b.readUInt16BE(o);
      if ((pid === 3 && (eid === 1 || eid === 10)) || pid === 0) { if (f === 12 || (f === 4 && fmt !== 12)) { sub = o; fmt = f; } }
    }
    if (sub < 0) return null;
    const glyphOf = (cp: number): number => {
      if (fmt === 12) {
        for (let k = 0, n = b.readUInt32BE(sub + 12); k < n; k++) { const r = sub + 16 + k * 12; const s = b.readUInt32BE(r), e = b.readUInt32BE(r + 4); if (cp >= s && cp <= e) return b.readUInt32BE(r + 8) + cp - s; }
        return 0;
      }
      if (cp > 0xffff) return 0;
      const seg2 = b.readUInt16BE(sub + 6); const ends = sub + 14, starts = ends + seg2 + 2, deltas = starts + seg2, ranges = deltas + seg2;
      for (let k = 0; k < seg2; k += 2) {
        if (b.readUInt16BE(ends + k) < cp) continue;
        const s = b.readUInt16BE(starts + k); if (s > cp) return 0;
        const d = b.readUInt16BE(deltas + k); const ro = b.readUInt16BE(ranges + k);
        if (!ro) return (cp + d) & 0xffff;
        const g = b.readUInt16BE(ranges + k + ro + 2 * (cp - s)); return g ? (g + d) & 0xffff : 0;
      }
      return 0;
    };
    const advance = (g: number) => b.readUInt16BE(hmtx + Math.min(g, nh - 1) * 4);
    const contours = (g: number, depth = 0): Pt[][] => {
      if (g >= numGlyphs || depth > 4) return [];
      const p0 = at(g); if (at(g + 1) === p0) return [];
      const p = glyf + p0; const nc = b.readInt16BE(p);
      if (nc < 0) { // composite glyph: parts with x/y offsets (and an optional scale)
        const out: Pt[][] = []; let q = p + 10; let flags: number;
        do {
          flags = b.readUInt16BE(q); const gi = b.readUInt16BE(q + 2); q += 4;
          let dx = 0, dy = 0;
          if (flags & 1) { dx = b.readInt16BE(q); dy = b.readInt16BE(q + 2); q += 4; } else { dx = b.readInt8(q); dy = b.readInt8(q + 1); q += 2; }
          if (!(flags & 2)) { dx = 0; dy = 0; } // point-matched parts: rare in Latin text; placed at the origin
          let sx = 1, sy = 1;
          if (flags & 8) { sx = sy = b.readInt16BE(q) / 16384; q += 2; } else if (flags & 0x40) { sx = b.readInt16BE(q) / 16384; sy = b.readInt16BE(q + 2) / 16384; q += 4; } else if (flags & 0x80) { sx = b.readInt16BE(q) / 16384; sy = b.readInt16BE(q + 6) / 16384; q += 8; }
          for (const c of contours(gi, depth + 1)) out.push(c.map((t) => ({ x: t.x * sx + dx, y: t.y * sy + dy, on: t.on })));
        } while (flags & 0x20);
        return out;
      }
      const endPts: number[] = []; for (let k = 0; k < nc; k++) endPts.push(b.readUInt16BE(p + 10 + k * 2));
      const n = (endPts.at(-1) ?? -1) + 1; let q = p + 10 + nc * 2; q += 2 + b.readUInt16BE(q);
      const fl: number[] = [];
      while (fl.length < n) { const f = b[q++]; fl.push(f); if (f & 8) { let r = b[q++]; while (r-- > 0) fl.push(f); } }
      const xs: number[] = []; let v = 0;
      for (const f of fl) { if (f & 2) { const d = b[q++]; v += f & 16 ? d : -d; } else if (!(f & 16)) { v += b.readInt16BE(q); q += 2; } xs.push(v); }
      const ys: number[] = []; v = 0;
      for (const f of fl) { if (f & 4) { const d = b[q++]; v += f & 32 ? d : -d; } else if (!(f & 32)) { v += b.readInt16BE(q); q += 2; } ys.push(v); }
      const out: Pt[][] = []; let s = 0;
      for (const e of endPts) { const c: Pt[] = []; for (let k = s; k <= e; k++) c.push({ x: xs[k], y: ys[k], on: !!(fl[k] & 1) }); out.push(c); s = e + 1; }
      return out;
    };
    return { unitsPerEm, ascender: b.readInt16BE(hhea + 4), descender: b.readInt16BE(hhea + 6), glyphOf, advance, contours };
  } catch { return null; }
}

/** A TrueType contour (on/off-curve points, quadratic) as a polygon, curves split into short lines. */
function flatten(c: Pt[], steps = 6): { x: number; y: number }[] {
  if (c.length < 2) return [];
  const pts = [...c]; let start = pts.findIndex((p) => p.on);
  if (start < 0) { pts.unshift({ x: (c[0].x + c[1].x) / 2, y: (c[0].y + c[1].y) / 2, on: true }); start = 0; }
  const seq = [...pts.slice(start), ...pts.slice(0, start)];
  const out = [{ x: seq[0].x, y: seq[0].y }];
  for (let k = 1; k <= seq.length; k++) {
    const p = seq[k % seq.length];
    if (p.on) { out.push({ x: p.x, y: p.y }); continue; }
    const nx = seq[(k + 1) % seq.length]; const end = nx.on ? nx : { x: (p.x + nx.x) / 2, y: (p.y + nx.y) / 2 };
    const a = out[out.length - 1];
    for (let s = 1; s <= steps; s++) { const t = s / steps, u = 1 - t; out.push({ x: u * u * a.x + 2 * u * t * p.x + t * t * end.x, y: u * u * a.y + 2 * u * t * p.y + t * t * end.y }); }
    if (nx.on) k++;
  }
  return out;
}

/** Coverage (0..1) of polygons on a w×h grid, non-zero winding, 4 sub-rows a pixel and exact horizontal span ends. */
function rasterise(polys: { x: number; y: number }[][], w: number, h: number): Float32Array {
  const cov = new Float32Array(w * h); const SUB = 4;
  const edges: { x0: number; y0: number; x1: number; y1: number; dir: number }[] = [];
  for (const poly of polys) for (let k = 0; k < poly.length; k++) {
    const a = poly[k], z = poly[(k + 1) % poly.length]; if (a.y === z.y) continue;
    edges.push(a.y < z.y ? { x0: a.x, y0: a.y, x1: z.x, y1: z.y, dir: 1 } : { x0: z.x, y0: z.y, x1: a.x, y1: a.y, dir: -1 });
  }
  for (let row = 0; row < h; row++) for (let s = 0; s < SUB; s++) {
    const y = row + (s + 0.5) / SUB; const xs: { x: number; d: number }[] = [];
    for (const e of edges) if (y >= e.y0 && y < e.y1) xs.push({ x: e.x0 + ((y - e.y0) / (e.y1 - e.y0)) * (e.x1 - e.x0), d: e.dir });
    xs.sort((p, q) => p.x - q.x); let wind = 0;
    for (let k = 0; k < xs.length - 1; k++) {
      wind += xs[k].d; if (!wind) continue;
      const a = Math.max(0, xs[k].x), z = Math.min(w, xs[k + 1].x); if (z <= a) continue;
      const ia = Math.floor(a), iz = Math.floor(z); const base = row * w;
      if (ia === iz) { cov[base + ia] += (z - a) / SUB; continue; }
      cov[base + ia] += (ia + 1 - a) / SUB; for (let x = ia + 1; x < iz; x++) cov[base + x] += 1 / SUB; if (iz < w) cov[base + iz] += (z - iz) / SUB;
    }
  }
  for (let k = 0; k < cov.length; k++) cov[k] = Math.min(1, cov[k]);
  return cov;
}

/** RGBA pixels as a PNG file. */
export function encodePng(w: number, h: number, rgba: Uint8Array): Buffer {
  const table = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
  const crc = (d: Buffer) => { let c = -1; for (const x of d) c = table[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t, 'latin1'), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** One caption (lines split by \n) as a PNG: white bold text on a rounded, half-transparent dark box. */
/** Look-alikes for characters a font often lacks. Hyphen variants always map to "-": some fonts give U+2011 an empty glyph, which
 * drew "flambé‑ing" and "cold‑brew" with a gap (live test). */
const SAME: Record<string, string> = { '\u2010': '-', '\u2011': '-', '\u2012': '-' };
const LOOKALIKE: Record<string, string> = { '\u2013': '-', '\u2014': '-', '\u2015': '-', '\u2212': '-', '\u2018': "'", '\u2019': "'", '\u201A': "'", '\u201C': '"', '\u201D': '"', '\u201E': '"', '\u2026': '...', '\u00A0': ' ', '\u2009': ' ', '\u202F': ' ', '\u2007': ' ' };
/** Glyphs for one character: itself; else a look-alike; else the letter without its accent; else nothing (never the empty-box glyph). */
export function glyphsFor(font: TtFont, ch: string): number[] {
  if (SAME[ch]) return [...SAME[ch]].map((c) => font.glyphOf(c.codePointAt(0)!));
  const g = font.glyphOf(ch.codePointAt(0)!); if (g) return [g];
  const alt = LOOKALIKE[ch] ?? ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  if (alt && alt !== ch) { const gs = [...alt].map((c) => font.glyphOf(c.codePointAt(0)!)); if (gs.every(Boolean)) return gs; }
  return ch.trim() ? [] : [font.glyphOf(32)];
}
export function captionPng(font: TtFont, text: string, sizePx: number): { png: Buffer; width: number; height: number } {
  const scale = sizePx / font.unitsPerEm; const lineH = Math.round((font.ascender - font.descender) * scale * 1.12);
  const pad = Math.round(sizePx * 0.4); const lines = text.split('\n').map((l) => [...l].flatMap((ch) => glyphsFor(font, ch)));
  const widths = lines.map((gs) => gs.reduce((s, g) => s + font.advance(g) * scale, 0));
  const W = Math.ceil(Math.max(1, ...widths) + pad * 2), H = lineH * lines.length + pad * 2;
  const polys: { x: number; y: number }[][] = [];
  lines.forEach((gs, li) => {
    let x = pad + (Math.max(...widths) - widths[li]) / 2; const base = pad + li * lineH + font.ascender * scale * 1.06;
    for (const g of gs) { for (const c of font.contours(g)) polys.push(flatten(c).map((p) => ({ x: x + p.x * scale, y: base - p.y * scale }))); x += font.advance(g) * scale; }
  });
  const ink = rasterise(polys, W, H); const px = new Uint8Array(W * H * 4); const r = Math.round(sizePx * 0.3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // rounded box corners
    const cx = x < r ? r - x - 0.5 : x >= W - r ? x - (W - r) + 0.5 : 0, cy = y < r ? r - y - 0.5 : y >= H - r ? y - (H - r) + 0.5 : 0;
    const boxA = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(cx, cy))) * 0.5;
    const t = ink[y * W + x]; const a = t + boxA * (1 - t); const k = (y * W + x) * 4;
    const v = a ? Math.round((255 * t) / a) : 0; px[k] = v; px[k + 1] = v; px[k + 2] = v; px[k + 3] = Math.round(a * 255);
  }
  return { png: encodePng(W, H, px), width: W, height: H };
}
