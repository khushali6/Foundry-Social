import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Credentials are encrypted at rest with AES-256-GCM. The master key comes from FOUNDRY_MASTER_KEY if set,
 * otherwise a random key is generated once and stored in <dataDir>/master.key (mode 0600) — kept out of the database
 * so a leaked foundry.db alone does not reveal API keys.
 */
export class SecretBox {
  private key: Buffer;
  constructor(dataDir: string, masterKey: string | null) {
    if (masterKey) {
      this.key = scryptSync(masterKey, 'foundry-secretbox-v1', 32);
    } else {
      fs.mkdirSync(dataDir, { recursive: true });
      const p = path.join(dataDir, 'master.key');
      if (!fs.existsSync(p)) fs.writeFileSync(p, randomBytes(32).toString('hex'), { mode: 0o600 });
      this.key = Buffer.from(fs.readFileSync(p, 'utf8').trim(), 'hex');
    }
  }
  encrypt(plain: string): { ciphertext: string; iv: string; tag: string } {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return { ciphertext: ct.toString('base64'), iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64') };
  }
  decrypt(p: { ciphertext: string; iv: string; tag: string }): string {
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(p.iv, 'base64'));
    d.setAuthTag(Buffer.from(p.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(p.ciphertext, 'base64')), d.final()]).toString('utf8');
  }
}
