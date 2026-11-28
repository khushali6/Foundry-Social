import { Foundry, loadConfig } from './core.js';
import { createApp } from './api/server.js';

const cfg = loadConfig();
const foundry = new Foundry(cfg);
foundry.start();
const app = createApp(foundry);
const server = app.listen(cfg.port, cfg.host, () => {
  const url = `http://${cfg.host === '0.0.0.0' ? 'localhost' : cfg.host}:${cfg.port}`;
  console.log(`\n  ◆ FOUNDRY runtime — Autonomous work. Human control.\n  API + web:  ${url}${cfg.webDist ? '' : '   (web build not found — run `npm run build`, or use `npm run dev` for the Vite UI on :5173)'}\n  Data dir:   ${cfg.dataDir}\n  Models:     ${foundry.providers.listModelConfigs().length} configured${foundry.setupRequired() ? '  → open the app to finish setup' : ''}\n`);
  if (!['127.0.0.1', 'localhost', '::1'].includes(cfg.host)) console.warn('  ⚠ Foundry is bound to a non-loopback address. It has no authentication — only do this behind a trusted reverse proxy / VPN.');
});
const shutdown = async () => { console.log('\nShutting down…'); server.close(); await foundry.stop(); process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
