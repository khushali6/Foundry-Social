/**
 * Visual-verification server (NOT part of the product): boots the real runtime + API with the scripted mock model so the UI can be
 * exercised without API credits.   npx tsx tests/uiHarness.ts   → http://127.0.0.1:4777
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Foundry } from '../src/core.js';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/api/server.js';
import type { ChatRequest } from '../src/providers/types.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foundry-ui-'));
const port = Number(process.env.PORT ?? 4777); const latency = Number(process.env.LATENCY ?? 2500);
const cfg = loadConfig({ dataDir: dir, dbPath: path.join(dir, 'f.db'), workspaceDir: path.join(dir, 'ws'), masterKey: 'ui', enableMockProvider: true, allowPrivateNetworks: true, port, webDist: path.resolve(import.meta.dirname, '../../web/dist') });
const f = new Foundry(cfg, { mailer: { configured: () => true, send: async () => ({ messageId: '<ui@foundry>' }) } });
f.presence.dwellMs = 3500;
if (!process.env.NO_MODEL) { const p = f.providers.create({ kind: 'mock', name: 'Mock' }); const m = f.providers.createModelConfig({ providerId: p.id, model: 'mock-model' }); f.settings.patch({ defaultModelConfigId: m.id }); }
f.search.override = { async search(q) { return [{ title: 'Acme AI — agents for teams', url: 'https://acme.example/about', snippet: `Result for ${q}` }]; } };
const calls: Record<string, number> = {};
const J = JSON.stringify; const long = (s: string) => `${s}\n\n- Source: https://acme.example/about\n- Verified against the company website.\n- Assumption: team size is approximate.`;
f.providers.mock()!.latencyMs = latency;
f.providers.mock()!.handler = (req: ChatRequest) => {
  const sys = req.messages[0].content; const key = sys.includes('PLANNING a workflow') ? 'plan' : sys.includes('The owner is speaking') ? 'chat' : (sys.match(/You are (\w+),/)?.[1] ?? 'x').toLowerCase();
  const n = (calls[key] = (calls[key] ?? 0) + 1);
  if (key === 'plan') return J({ title: 'AI startup research & outreach', summary: 'Research in parallel, draft outreach, review, then deliver.', tasks: [
    { key: 'r1', title: 'Research 50 AI startups', description: 'Research AI startups and identify their founders with source URLs.', agent: 'Noah', dependsOn: [] },
    { key: 'i1', title: 'Explore outreach angles', description: 'Brainstorm three creative outreach angles without inventing facts.', agent: 'Bobo', dependsOn: [] },
    { key: 'c1', title: 'Draft personalised emails', description: 'Draft personalised outreach emails for the top founders; do not send them.', agent: 'Nia', dependsOn: ['r1', 'i1'] },
    { key: 'q1', title: 'Review research and drafts', description: 'Review the research and drafts for accuracy and tone.', agent: 'Ava', dependsOn: ['c1'], kind: 'review' },
    { key: 'd1', title: 'Deliver report and send emails', description: 'Prepare the final report; ask the owner before sending any email.', agent: 'Leo', dependsOn: ['q1'], kind: 'deliver' }] });
  if (key === 'chat') return J({ reply: 'On it — I will keep an eye on that.', actions: [] });
  if (key === 'ava') return J({ action: 'final', result: long('Review: the research is solid and the drafts match the brand voice.'), summary: 'Passed review', verdict: 'pass', issues: [] });
  if (key === 'leo') return n === 1 ? J({ action: 'tool', tool: 'generate_report', args: { title: 'AI Startup Outreach Report', sections: [{ heading: 'Findings', body: 'Acme AI — founder John Roe. See sources.' }] } }) : n === 2 ? J({ action: 'tool', tool: 'send_email', args: { to: 'john@acme.example', subject: 'Loved what Acme is building', body: 'Hi John — we admired Acme\'s approach to agent platforms and would love to chat.' } }) : J({ action: 'final', result: long('Report delivered; outreach email sent after your approval.'), summary: 'Delivered' });
  if (n % 2 === 1 && ['noah', 'nia'].includes(key)) return J({ action: 'tool', tool: key === 'noah' ? 'web_search' : 'draft_email', args: key === 'noah' ? { query: 'AI startups founders 2026' } : { to: 'john@acme.example', subject: 'Loved what Acme is building', body: 'Hi John — we admired Acme\'s approach to agent platforms.' } });
  return J({ action: 'final', result: long(`${key} finished the assigned work.`), summary: `${key} done`, memories: [{ kind: 'fact', content: `${key} verified Acme's site`, importance: 0.6 }] });
};
f.start();
createApp(f).listen(port, '127.0.0.1', () => console.log(`ui harness on http://127.0.0.1:${port} (data ${dir})`));
