import { Foundry, loadConfig } from './core.js';
import { createApp } from './api/server.js';
import { createMultiUserApp, multiUserOptionsFromEnv } from './auth/multiUser.js';

const cfg = loadConfig();

if (process.env.FOUNDRY_MULTI_USER === '1') {
  const opts = multiUserOptionsFromEnv();
  const mu = createMultiUserApp(cfg, opts);
  const server = mu.app.listen(cfg.port, cfg.host, () => {
    const ways = [opts.google && 'Google', opts.github && 'GitHub', opts.passwordSignup && 'email + password'].filter(Boolean).join(', ') || 'none (set GOOGLE_/GITHUB_CLIENT_ID and _SECRET)';
    console.log(`\n  ◆ FOUNDRY (multi-user)\n  Listening:  http://${cfg.host}:${cfg.port}\n  Public URL: ${opts.publicUrl}\n  Sign-in:    ${ways}\n  Invite list: ${opts.allowedEmails.length ? opts.allowedEmails.join(', ') : 'open to anyone'}\n  Data dir:   ${cfg.dataDir}\n`);
  });
  const shutdown = async () => { console.log('\nShutting down…'); server.close(); await mu.stop(); process.exit(0); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
} else {
  const foundry = new Foundry(cfg);
  foundry.start();
  const app = createApp(foundry);
  const server = app.listen(cfg.port, cfg.host, () => {
    const url = `http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${cfg.port}`;
    console.log(`\n  ◆ FOUNDRY runtime — Autonomous work. Human control.\n  API + web:  ${url}${cfg.webDist ? '' : '   (web build not found — run \`npm run build\`, or use \`npm run dev\` for the Vite UI on :5173)'}\n  Data dir:   ${cfg.dataDir}\n  Models:     ${foundry.providers.listModelConfigs().length} configured${foundry.setupRequired() ? '  → open the app to finish setup' : ''}\n`);
    if (!['127.0.0.1', 'localhost', '::1'].includes(cfg.host)) console.warn('  ⚠ Foundry is bound to a non-loopback address without sign-in. Use FOUNDRY_MULTI_USER=1 for a shared server.');
  });
  const shutdown = async () => { console.log('\nShutting down…'); server.close(); await foundry.stop(); process.exit(0); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}
