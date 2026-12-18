import './legacyNames.js'; // first: reads old FOUNDRY_* settings as OVELLE_*
import { Ovelle, loadConfig } from './core.js';
import { createApp } from './api/server.js';
import { createMultiUserApp, multiUserOptionsFromEnv } from './auth/multiUser.js';

const cfg = loadConfig();

if (process.env.OVELLE_MULTI_USER === '1') {
  const opts = multiUserOptionsFromEnv();
  const mu = createMultiUserApp(cfg, opts);
  const server = mu.app.listen(cfg.port, cfg.host, () => {
    console.log(`\n  ◆ OVELLE (multi-user, sign-in by Clerk)\n  Listening:  http://${cfg.host}:${cfg.port}\n  Public URL: ${opts.publicUrl}\n  Data dir:   ${cfg.dataDir}\n`);
  });
  const shutdown = async () => { console.log('\nShutting down…'); server.close(); await mu.stop(); process.exit(0); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
} else {
  const ovelle = new Ovelle(cfg);
  ovelle.start();
  const app = createApp(ovelle);
  const server = app.listen(cfg.port, cfg.host, () => {
    const url = `http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${cfg.port}`;
    console.log(`\n  ◆ OVELLE runtime — Autonomous work. Human control.\n  API + web:  ${url}${cfg.webDist ? '' : '   (web build not found — run \`npm run build\`, or use \`npm run dev\` for the Vite UI on :5173)'}\n  Data dir:   ${cfg.dataDir}\n  Models:     ${ovelle.providers.listModelConfigs().length} configured${ovelle.setupRequired() ? '  → open the app to finish setup' : ''}\n`);
    if (!['127.0.0.1', 'localhost', '::1'].includes(cfg.host)) console.warn('  ⚠ Ovelle is bound to a non-loopback address without sign-in. Use OVELLE_MULTI_USER=1 for a shared server.');
  });
  const shutdown = async () => { console.log('\nShutting down…'); server.close(); await ovelle.stop(); process.exit(0); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}
