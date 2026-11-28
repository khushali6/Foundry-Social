/**
 * Real-provider integration tests. They spend YOUR API credits, so they only run when you opt in:
 *
 *   FOUNDRY_IT_PROVIDER=groq FOUNDRY_IT_MODEL=<model id> FOUNDRY_IT_API_KEY=<your key> npm run test:integration
 *   (optional: FOUNDRY_IT_BASE_URL=... for openai_compatible / ollama; ollama needs no key)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Foundry } from '../../src/core.js';
import { loadConfig } from '../../src/config.js';

const kind = process.env.FOUNDRY_IT_PROVIDER; const model = process.env.FOUNDRY_IT_MODEL; const key = process.env.FOUNDRY_IT_API_KEY;
const enabled = !!kind && !!model && (!!key || kind === 'ollama' || kind === 'openai_compatible');
const maybe = enabled ? describe : describe.skip;

maybe(`real provider (${kind}/${model})`, () => {
  const make = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foundry-it-'));
    const f = new Foundry(loadConfig({ dataDir: dir, dbPath: path.join(dir, 'f.db'), workspaceDir: path.join(dir, 'ws'), masterKey: 'it', allowPrivateNetworks: false }));
    const p = f.providers.create({ kind: kind!, name: 'IT', apiKey: key, baseUrl: process.env.FOUNDRY_IT_BASE_URL });
    const m = f.providers.createModelConfig({ providerId: p.id, model: model!, maxTokens: 1500 });
    f.settings.patch({ defaultModelConfigId: m.id, taskTimeoutMs: 240_000 });
    f.search.override = { async search(q) { return [{ title: 'Example Domain', url: 'https://example.com', snippet: `Search stub for: ${q}` }]; } };
    return { f, p, dir };
  };
  it('connects, lists models and completes a ping', async () => {
    const { f, p } = make(); const r = await f.providers.test(p.id, model);
    expect(r.error ?? '').toBe(''); expect(r.ok).toBe(true); await f.stop();
  }, 60_000);
  it('runs a small workflow end-to-end with the real model (plan → work → deliver)', async () => {
    const { f } = make();
    const wf = f.engine.createWorkflow('Fetch https://example.com with your tools and write a 3-bullet summary of what the page is. One research task, then deliver. No emails.');
    const t0 = Date.now(); let w = f.workflows.dto(wf.id);
    while (!['completed', 'failed', 'needs_attention'].includes(w.status) && Date.now() - t0 < 300_000) { await new Promise((r) => setTimeout(r, 1000)); w = f.workflows.dto(wf.id); }
    console.log(w.status, w.tasks.map((t) => `${t.key}:${t.status}${t.error ? ` (${t.error})` : ''}`).join(' | '), 'tokens', w.tokensUsed);
    expect(w.status).toBe('completed'); expect(f.usage.summary().totals.calls).toBeGreaterThan(2); expect(f.deliverables.list(wf.id).length).toBeGreaterThan(0);
    await f.stop();
  }, 330_000);
});
