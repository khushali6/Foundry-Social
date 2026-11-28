import nodemailer from 'nodemailer';
import type { RuntimeConfig } from '../config.js';
import { FoundryError } from '../errors.js';

export interface Mailer { configured(): boolean; send(m: { from: string; to: string; subject: string; text: string }): Promise<{ messageId: string }> }
export class SmtpMailer implements Mailer {
  constructor(private cfg: RuntimeConfig) {}
  configured() { return !!this.cfg.smtp; }
  async send(m: { from: string; to: string; subject: string; text: string }) {
    if (!this.cfg.smtp) throw new FoundryError('missing_input', 'SMTP is not configured. Set SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS in .env to enable sending. The draft is saved and not sent.');
    const t = nodemailer.createTransport({ host: this.cfg.smtp.host, port: this.cfg.smtp.port, secure: this.cfg.smtp.secure, auth: this.cfg.smtp.user ? { user: this.cfg.smtp.user, pass: this.cfg.smtp.pass ?? '' } : undefined });
    try { const r = await t.sendMail(m); return { messageId: r.messageId }; }
    catch (e) { throw new FoundryError('tool_failure', `SMTP send failed: ${(e as Error).message}`); }
  }
}
