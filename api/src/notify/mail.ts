import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config.js';

export type Mail = { to: string; subject: string; text: string; html: string; headers?: Record<string, string> };
export type Sender = (m: Mail) => Promise<void>;

let transport: Transporter | null = null;

const smtpSender: Sender = async (m) => {
  // SMTP_HOST=log prints emails to the console instead of sending (handy when no mail server is running).
  if (config.SMTP_HOST === 'log') {
    console.log(`\n--- EMAIL to ${m.to} ---\nSubject: ${m.subject}\n${m.text}\n--- end ---\n`);
    return;
  }
  transport ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465, // 587 upgrades with STARTTLS automatically
    auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
  });
  await transport.sendMail({ from: config.MAIL_FROM, to: m.to, subject: m.subject, text: m.text, html: m.html, headers: m.headers });
};

let sender: Sender = smtpSender;
export const setMailer = (s: Sender | null) => { sender = s ?? smtpSender; };
export const sendMail = (m: Mail) => sender(m);
