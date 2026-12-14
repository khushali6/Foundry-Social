import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export interface User { id: string; email: string; name: string; avatarUrl: string | null; createdAt: string }
interface UserRow { id: string; email: string; name: string; avatar_url: string | null; password_hash: string | null; created_at: string }
export type OAuthProvider = 'google' | 'github';

const SESSION_DAYS = 30;
const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const toUser = (r: UserRow): User => ({ id: r.id, email: r.email, name: r.name, avatarUrl: r.avatar_url, createdAt: r.created_at });

/** Accounts and sessions for multi-user mode. Kept in its own database, apart from each user's workspace. */
export class AuthStore {
  private db: Database.Database;
  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, { recursive: true });
    this.db = new Database(path.join(dataDir, 'auth.db'));
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, avatar_url TEXT, password_hash TEXT, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS identities (provider TEXT NOT NULL, provider_id TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (provider, provider_id));
      CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL, created_at TEXT NOT NULL);
    `);
  }
  close() { this.db.close(); }
  listUserIds(): string[] { return (this.db.prepare('SELECT id FROM users').all() as { id: string }[]).map((r) => r.id); }
  get(id: string): User | null { const r = this.db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined; return r ? toUser(r) : null; }
  private byEmail(email: string) { return this.db.prepare('SELECT * FROM users WHERE email=?').get(email.toLowerCase()) as UserRow | undefined; }
  private insert(email: string, name: string, avatar: string | null, hash: string | null): UserRow {
    const row: UserRow = { id: `u_${crypto.randomBytes(9).toString('base64url')}`, email: email.toLowerCase(), name: name.slice(0, 80) || email.split('@')[0], avatar_url: avatar, password_hash: hash, created_at: new Date().toISOString() };
    this.db.prepare('INSERT INTO users (id,email,name,avatar_url,password_hash,created_at) VALUES (@id,@email,@name,@avatar_url,@password_hash,@created_at)').run(row);
    return row;
  }

  /**
   * Sign in with a provider-verified email. An existing account with the same email is linked; its password
   * (which was never email-verified) is cleared so nobody who pre-registered the address keeps access.
   */
  upsertOAuth(provider: OAuthProvider, providerId: string, email: string, name: string, avatar: string | null, canCreate: boolean): User | null {
    return this.db.transaction(() => {
      const linked = this.db.prepare('SELECT user_id FROM identities WHERE provider=? AND provider_id=?').get(provider, providerId) as { user_id: string } | undefined;
      if (linked) return this.get(linked.user_id);
      let row = this.byEmail(email);
      if (row) this.db.prepare('UPDATE users SET password_hash=NULL, avatar_url=COALESCE(avatar_url, ?) WHERE id=?').run(avatar, row.id);
      else { if (!canCreate) return null; row = this.insert(email, name, avatar, null); }
      this.db.prepare('INSERT INTO identities (provider,provider_id,user_id) VALUES (?,?,?)').run(provider, providerId, row.id);
      return this.get(row.id);
    })();
  }

  signUpPassword(email: string, name: string, password: string): User | 'exists' {
    if (this.byEmail(email)) return 'exists';
    return toUser(this.insert(email, name, null, hashPassword(password)));
  }
  checkPassword(email: string, password: string): User | null {
    const r = this.byEmail(email);
    if (!r?.password_hash) { hashPassword(password); return null; } // same work either way
    return verifyPassword(password, r.password_hash) ? toUser(r) : null;
  }

  createSession(userId: string): string {
    const token = crypto.randomBytes(32).toString('base64url');
    const exp = new Date(Date.now() + SESSION_DAYS * 864e5).toISOString();
    this.db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)').run(sha(token), userId, exp, new Date().toISOString());
    this.db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
    return token;
  }
  userForSession(token: string | undefined): User | null {
    if (!token) return null;
    const r = this.db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash=?').get(sha(token)) as { user_id: string; expires_at: string } | undefined;
    if (!r || r.expires_at < new Date().toISOString()) return null;
    return this.get(r.user_id);
  }
  endSession(token: string | undefined) { if (token) this.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha(token)); }
}

export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [alg, s, k] = stored.split('$');
  if (alg !== 'scrypt' || !s || !k) return false;
  const want = Buffer.from(k, 'base64');
  const got = crypto.scryptSync(pw, Buffer.from(s, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return crypto.timingSafeEqual(want, got);
}
