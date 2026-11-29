import nodemailer from 'nodemailer';
import { FoundryError } from '../errors.js';

export interface Mailer { configured(): boolean; send(m: { from: string; to: string; subject: string; text: string }): Promise<{ messageId: string }> }
export class SmtpMailer implements Mailer {
  constructor(private smtp: () => { host: string; port: number; user: string | null; pass: string | null; secure: boolean } | null) {}
  configured() { return !!this.smtp(); }
  async send(m: { from: string; to: string; subject: string; text: string }) {
    const smtp = this.smtp();
    if (!smtp) throw new FoundryError('missing_input', 'SMTP is not configured. Add it in the Env tab (or SMTP_* in .env) to enable sending. The draft is saved and not sent.');
    const t = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.secure, auth: smtp.user ? { user: smtp.user, pass: smtp.pass ?? '' } : undefined });
    try { const r = await t.sendMail(m); return { messageId: r.messageId }; }
    catch (e) { throw new FoundryError('tool_failure', `SMTP send failed: ${(e as Error).message}`); }
  }
}
