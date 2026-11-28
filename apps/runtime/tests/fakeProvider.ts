import http from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeReq { method: string; url: string; headers: http.IncomingHttpHeaders; body: any }
export type FakeHandler = (r: FakeReq, res: http.ServerResponse) => void;
export async function startServer(handler: FakeHandler): Promise<{ url: string; requests: FakeReq[]; close(): Promise<void> }> {
  const requests: FakeReq[] = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8'); let body: any = raw; try { body = raw ? JSON.parse(raw) : undefined; } catch { /* keep raw */ }
      const r = { method: req.method!, url: req.url!, headers: req.headers, body }; requests.push(r); handler(r, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return { url: `http://127.0.0.1:${port}`, requests, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) };
}
export const json = (res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
