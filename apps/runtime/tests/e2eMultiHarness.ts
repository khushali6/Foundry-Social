/**
 * Multi-user end-to-end check server (NOT part of the product). Runs the real multi-user app and web build with a locally
 * generated signing key instead of Clerk, so a browser can be signed in as different users by setting the __session cookie.
 * The Clerk sign-in pages themselves are not exercised. Writes the private key to E2E_KEY_FILE for the test driver.
 *   E2E_KEY_FILE=/path/key.pem PORT=4792 npx tsx tests/e2eMultiHarness.ts
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { createMultiUserApp } from '../src/auth/multiUser.js';

const port = Number(process.env.PORT ?? 4792); const origin = `http://127.0.0.1:${port}`;
const keyFile = process.env.E2E_KEY_FILE ?? path.join(os.tmpdir(), 'foundry-e2e-key.pem');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foundry-mu-e2e-'));
const cfg = loadConfig({ dataDir: dir, dbPath: path.join(dir, 'x.db'), workspaceDir: path.join(dir, 'ws'), masterKey: 'e2e-master-key', port, webDist: path.resolve(import.meta.dirname, '../../web/dist') });
const PK = `pk_test_${Buffer.from('example.clerk.accounts.dev$').toString('base64')}`;
const mu = createMultiUserApp(cfg, { publicUrl: origin, publishableKey: PK, secretKey: null, jwtKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(), clerkJsVersion: '5' });
mu.app.listen(port, '127.0.0.1', () => console.log(`multi-user e2e on ${origin} (data ${dir}, key ${keyFile})`));
