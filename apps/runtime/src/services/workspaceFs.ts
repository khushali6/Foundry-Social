import fs from 'node:fs';
import path from 'node:path';
import { FoundryError } from '../errors.js';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** Sandboxed file area. Every path is resolved inside `root`; symlink and `..` escapes are rejected. */
export class WorkspaceFs {
  readonly root: string;
  constructor(root: string) { this.root = path.resolve(root); fs.mkdirSync(this.root, { recursive: true }); }
  resolve(rel: string): string {
    if (!rel || rel.includes('\0')) throw new FoundryError('missing_input', 'Path is empty or invalid');
    const abs = path.resolve(this.root, rel.replace(/^[/\\]+/, ''));
    const relative = path.relative(this.root, abs);
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new FoundryError('permission', `Path escapes the workspace: ${rel}`);
    // Resolve symlinks of the deepest existing ancestor to make sure the real path is still inside the root.
    let probe = abs;
    while (!fs.existsSync(probe) && probe !== this.root) probe = path.dirname(probe);
    const real = fs.realpathSync(probe); const realRoot = fs.realpathSync(this.root);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) throw new FoundryError('permission', `Path escapes the workspace via symlink: ${rel}`);
    return abs;
  }
  read(rel: string, maxChars = 60_000): { content: string; truncated: boolean; bytes: number } {
    const p = this.resolve(rel);
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new FoundryError('missing_input', `File not found: ${rel}`);
    const st = fs.statSync(p);
    if (st.size > MAX_FILE_BYTES * 4) throw new FoundryError('bad_request', `File too large to read (${st.size} bytes)`);
    const content = fs.readFileSync(p, 'utf8');
    return { content: content.slice(0, maxChars), truncated: content.length > maxChars, bytes: st.size };
  }
  write(rel: string, content: string, overwrite = true): string {
    if (Buffer.byteLength(content) > MAX_FILE_BYTES) throw new FoundryError('bad_request', `Content exceeds ${MAX_FILE_BYTES} bytes`);
    const p = this.resolve(rel);
    if (!overwrite && fs.existsSync(p)) throw new FoundryError('bad_request', `File already exists: ${rel} (set overwrite=true to replace)`);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content, 'utf8');
    return path.relative(this.root, p);
  }
  list(rel = '.'): { name: string; type: 'file' | 'dir'; bytes: number }[] {
    const p = rel === '.' ? this.root : this.resolve(rel);
    if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) throw new FoundryError('missing_input', `Directory not found: ${rel}`);
    return fs.readdirSync(p, { withFileTypes: true }).map((d) => ({ name: d.name, type: d.isDirectory() ? 'dir' as const : 'file' as const, bytes: d.isFile() ? fs.statSync(path.join(p, d.name)).size : 0 })).sort((a, b) => a.name.localeCompare(b.name));
  }
  delete(rel: string): void {
    const p = this.resolve(rel);
    if (p === this.root) throw new FoundryError('permission', 'Cannot delete the workspace root');
    if (!fs.existsSync(p)) throw new FoundryError('missing_input', `Not found: ${rel}`);
    if (fs.statSync(p).isDirectory()) throw new FoundryError('bad_request', 'Only files can be deleted, not directories');
    fs.unlinkSync(p);
  }
  exists(rel: string) { try { return fs.existsSync(this.resolve(rel)); } catch { return false; } }
}
