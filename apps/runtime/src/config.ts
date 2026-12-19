import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { adoptLegacyEnv } from './legacyNames.js';

export interface RuntimeConfig {
  host: string; port: number; dataDir: string; dbPath: string; workspaceDir: string; masterKey: string | null;
  webDist: string | null; allowPrivateNetworks: boolean; enableMockProvider: boolean; corsOrigins: string[];
  smtp: { host: string; port: number; user: string | null; pass: string | null; secure: boolean } | null;
  braveKey: string | null; tavilyKey: string | null;
}

export function loadConfig(overrides: Partial<RuntimeConfig> = {}): RuntimeConfig {
  // Tests never read the developer's .env (it can hold real keys and switch on multi-user mode).
  if (!process.env.VITEST) {
    dotenv.config({ path: path.resolve(process.cwd(), '.env') });
    dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
  }
  adoptLegacyEnv(); // a .env written before the rename uses FOUNDRY_* names
  const dataDir = path.resolve(process.env.OVELLE_DATA_DIR ?? path.resolve(process.cwd(), process.cwd().endsWith('runtime') ? '../../data' : 'data'));
  const webDistCandidate = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  const smtpHost = process.env.SMTP_HOST;
  const cfg: RuntimeConfig = {
    host: process.env.OVELLE_HOST ?? '127.0.0.1',
    port: Number(process.env.OVELLE_PORT ?? 4777),
    dataDir,
    dbPath: process.env.OVELLE_DB_PATH ?? path.join(dataDir, 'ovelle.db'),
    workspaceDir: process.env.OVELLE_WORKSPACE_DIR ?? path.join(dataDir, 'workspace'),
    masterKey: process.env.OVELLE_MASTER_KEY ?? null,
    webDist: fs.existsSync(webDistCandidate) ? webDistCandidate : null,
    allowPrivateNetworks: process.env.OVELLE_ALLOW_PRIVATE_NETWORKS === '1',
    enableMockProvider: process.env.OVELLE_ENABLE_MOCK_PROVIDER === '1',
    corsOrigins: (process.env.OVELLE_CORS_ORIGINS ?? 'http://127.0.0.1:5173,http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
    smtp: smtpHost ? { host: smtpHost, port: Number(process.env.SMTP_PORT ?? 587), user: process.env.SMTP_USER ?? null, pass: process.env.SMTP_PASS ?? null, secure: process.env.SMTP_SECURE === '1' } : null,
    braveKey: process.env.BRAVE_API_KEY ?? null,
    tavilyKey: process.env.TAVILY_API_KEY ?? null,
    ...overrides,
  };
  return cfg;
}
