#!/usr/bin/env node
/**
 * Vercel build for Ovelle's web app (the static front end). Run by vercel.json as the build command.
 *
 * Two modes. With OVELLE_BACKEND_URL unset, only the landing page and the /get page (how to run Ovelle locally) are
 * published, and the landing's "Open Ovelle" buttons lead to /get. With it set, Vercel serves the built web app; every call to the server (/api/* and /auth/*) is passed on to the Ovelle server you run
 * elsewhere (see docs/DEPLOYMENT.md). The server's address comes from the OVELLE_BACKEND_URL environment variable, set in the
 * Vercel project settings. It is read here, at build time, and written into the Build Output API routing file, because
 * vercel.json cannot read environment variables.
 *
 * The browser only ever talks to the Vercel address, so sign-in cookies and the server's same-origin check keep working: set
 * OVELLE_PUBLIC_URL on the server to the Vercel address people open.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error(`\nvercel-build: ${m}\n`); process.exit(1); };

const raw = (process.env.OVELLE_BACKEND_URL ?? '').trim();

// 0. No server address: publish the landing page only. The app itself runs on each person's computer, so every
//    "Open Ovelle" button becomes "Get Ovelle" and leads to /get, which shows how to clone and run it locally.
if (!raw) {
  const pub = join(root, 'apps/web/public');
  const out = join(root, '.vercel/output');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'static'), { recursive: true });
  for (const p of ['site', 'brand', 'get.html']) cpSync(join(pub, p), join(out, 'static', p), { recursive: true });
  const page = join(out, 'static/site/index.html');
  let html = readFileSync(page, 'utf8');
  const before = html;
  html = html.replaceAll('href="/">Open Ovelle</a>', 'href="/get">Get Ovelle</a>').replace('<li><a href="/login">Sign in</a></li>', '');
  if (html === before || html.includes('>Open Ovelle<')) fail('Could not point every "Open Ovelle" button at /get; check apps/web/public/site/index.html.');
  writeFileSync(page, html);
  const repo = (process.env.OVELLE_REPO ?? '').trim(); const branch = (process.env.OVELLE_BRANCH ?? '').trim();
  if (repo || branch) {
    if ((repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) || (branch && !/^[\w./-]+$/.test(branch))) fail('OVELLE_REPO must look like owner/name and OVELLE_BRANCH like main.');
    const get = join(out, 'static/get.html'); let g = readFileSync(get, 'utf8');
    if (repo) g = g.replace("REPO = 'khushali6/foundry-social'", `REPO = '${repo}'`);
    if (branch) g = g.replace("BRANCH = 'studio-transformation'", `BRANCH = '${branch}'`);
    writeFileSync(get, g);
  }
  const headers = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'", 'Referrer-Policy': 'same-origin' };
  const config = {
    version: 3,
    routes: [
      { src: '/(.*)', headers, continue: true },
      { src: '^/$', dest: '/site/index.html' },
      { src: '^/get/?$', dest: '/get.html' },
      // The app, sign-in and API live on each person's computer, not here.
      { src: '^/(?:login|waitlist|admin|app)/?$', status: 307, headers: { Location: '/get' } },
      { src: '^/(?:api|auth|admin/api)/.*$', status: 404, dest: '/get.html' },
      { handle: 'filesystem' },
      { src: '^/site/?$', dest: '/site/index.html' },
      { src: '/(.*)', status: 307, headers: { Location: '/' } },
    ],
  };
  writeFileSync(join(out, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);
  console.log('vercel-build: OVELLE_BACKEND_URL is not set, so only the landing page and /get are published (the app runs locally).');
  process.exit(0);
}

// 1. The server address must be a plain https origin.
let backend;
try { backend = new URL(raw); } catch { fail('OVELLE_BACKEND_URL is not a valid address.'); }
if (backend.protocol !== 'https:') fail('OVELLE_BACKEND_URL must start with https://');
if (backend.username || backend.password) fail('OVELLE_BACKEND_URL must not contain a username or password.');
if (backend.pathname !== '/' || backend.search || backend.hash) fail('OVELLE_BACKEND_URL must be the bare address of the server, with no path.');
const host = backend.hostname.toLowerCase();
if (host === 'localhost' || /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || host.endsWith('.local') || host.endsWith('.internal')) fail('OVELLE_BACKEND_URL must be a public address.');
const origin = backend.origin;

// 2. Build the shared types and the web app.
const run = (args) => { const r = spawnSync('npm', args, { cwd: root, stdio: 'inherit', env: process.env }); if (r.status !== 0) fail(`npm ${args.join(' ')} failed.`); };
run(['run', 'build', '-w', '@ovelle/shared']);
run(['run', 'build', '-w', '@ovelle/web']);
const dist = join(root, 'apps/web/dist');
if (!existsSync(join(dist, 'index.html'))) fail('The web build did not produce apps/web/dist/index.html.');

// 3. Build Output API: static files plus routes. /api and /auth go to the server; everything else is the app.
const out = join(root, '.vercel/output');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'static'), { recursive: true });
cpSync(dist, join(out, 'static'), { recursive: true });
const headers = { 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'", 'Referrer-Policy': 'same-origin' };
const config = {
  version: 3,
  routes: [
    { src: '/(.*)', headers, continue: true },
    // Never let Vercel's CDN keep a copy of anything personal: no caching of proxied API replies.
    { src: '^/(?:api|auth|admin/api)/', headers: { 'x-vercel-enable-rewrite-caching': '0', 'Cache-Control': 'no-store' }, continue: true },
    { src: '^/api/(.*)$', dest: `${origin}/api/$1` },
    { src: '^/auth/(.*)$', dest: `${origin}/auth/$1` },
    { src: '^/admin/api/(.*)$', dest: `${origin}/admin/api/$1` },
    { src: '^/login/?$', dest: '/login.html' },
    { src: '^/waitlist/?$', dest: '/waitlist.html' },
    { src: '^/admin/?$', dest: '/admin.html' },
    { handle: 'filesystem' },
    { src: '^/site/?$', dest: '/site/index.html' },
    { src: '/(.*)', dest: '/index.html' },
  ],
};
writeFileSync(join(out, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);
console.log(`vercel-build: web app built; /api and /auth are passed on to ${origin}`);
