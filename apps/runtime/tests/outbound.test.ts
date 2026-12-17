import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { guardOutbound } from '../src/security/outbound.js';
import { httpJson } from '../src/providers/http.js';

// A stand-in for something on the server's private network that must stay out of reach on a shared server.
let srv: http.Server; let port = 0;
beforeAll(async () => { srv = http.createServer((_q, r) => { r.setHeader('content-type', 'application/json'); r.end('{"secret":"internal"}'); }).listen(0, '127.0.0.1'); await new Promise((r) => srv.once('listening', r)); port = (srv.address() as AddressInfo).port; });
afterAll(async () => { guardOutbound(false); await new Promise((r) => srv.close(r)); });

describe('outbound guard (shared server)', () => {
  it('is off on a personal install, so a local provider works', async () => {
    guardOutbound(false);
    expect((await httpJson(`http://127.0.0.1:${port}/v1/models`, { method: 'GET', timeoutMs: 3000 })).json.secret).toBe('internal');
  });
  it('refuses private addresses by IP and by a name that resolves to one', async () => {
    guardOutbound(true);
    await expect(httpJson(`http://127.0.0.1:${port}/v1/models`, { method: 'GET', timeoutMs: 3000 })).rejects.toMatchObject({ kind: 'permission' });
    await expect(httpJson(`http://[::ffff:127.0.0.1]:${port}/v1/models`, { method: 'GET', timeoutMs: 3000 })).rejects.toMatchObject({ kind: 'permission' });
    await expect(httpJson(`http://localhost:${port}/v1/models`, { method: 'GET', timeoutMs: 3000 })).rejects.toMatchObject({ kind: 'permission' });
  });
  it('lets the operator allow one named host and port', async () => {
    guardOutbound(true, [`127.0.0.1:${port}`]);
    expect((await httpJson(`http://127.0.0.1:${port}/v1/models`, { method: 'GET', timeoutMs: 3000 })).json.secret).toBe('internal');
    await expect(httpJson(`http://localhost:${port}/x`, { method: 'GET', timeoutMs: 3000 })).rejects.toMatchObject({ kind: 'permission' });
  });
});
