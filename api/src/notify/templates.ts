import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import type { Mail } from './mail.js';

// Job titles and company names come from scraped sources: always escape before putting them in HTML.
export const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const webUrl = (path: string) => `${config.WEB_ORIGIN.replace(/\/$/, '')}${path}`;

export const makeUnsubToken = (userId: number) => jwt.sign({ sub: String(userId), purpose: 'unsubscribe' }, config.JWT_SECRET, { expiresIn: '365d' });
export function readUnsubToken(token: string): number | null {
  try {
    const p = jwt.verify(token, config.JWT_SECRET) as { sub: string; purpose?: string };
    return p.purpose === 'unsubscribe' ? Number(p.sub) : null;
  } catch { return null; }
}

export type AlertItem = { jobId: number; title: string; company: string; location: string | null; score: number; reasons: string[] };

export function jobAlertEmail(to: string, userId: number, items: AlertItem[], opts: { digest: boolean; total: number }): Mail {
  const unsub = webUrl(`/unsubscribe?token=${encodeURIComponent(makeUnsubToken(userId))}`);
  const n = opts.total;
  const subject = n === 1 ? `New match: ${items[0].title} at ${items[0].company}` : `${n} new jobs match your profile`;
  const more = n - items.length;
  const text = [
    opts.digest ? 'Your daily iSearch digest' : 'New jobs that match your profile',
    '',
    ...items.flatMap((i) => [`${i.title} at ${i.company}${i.location ? ` (${i.location})` : ''} - ${i.score}% match`, `  ${i.reasons.join(' | ')}`, `  ${webUrl(`/jobs/${i.jobId}`)}`, '']),
    ...(more > 0 ? [`...and ${more} more: ${webUrl('/notifications')}`, ''] : []),
    `Change what you receive: ${webUrl('/settings')}`,
    `Unsubscribe from emails: ${unsub}`,
  ].join('\n');
  const rows = items.map((i) => `
    <tr><td style="padding:14px 0;border-bottom:1px solid #e2e8f0">
      <a href="${esc(webUrl(`/jobs/${i.jobId}`))}" style="font-size:16px;font-weight:600;color:#4338ca;text-decoration:none">${esc(i.title)}</a>
      <div style="color:#475569;font-size:14px;margin-top:2px">${esc(i.company)}${i.location ? ` &middot; ${esc(i.location)}` : ''}</div>
      <div style="color:#64748b;font-size:13px;margin-top:6px"><b style="color:#047857">${i.score}% match</b> &middot; ${esc(i.reasons.join(' | '))}</div>
    </td></tr>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:Inter,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px">
    <tr><td><div style="font-size:20px;font-weight:800;color:#0f172a">iSearch</div>
    <h1 style="font-size:20px;margin:16px 0 4px;color:#0f172a">${opts.digest ? 'Your daily digest' : 'New jobs for you'}</h1>
    <p style="margin:0 0 8px;color:#475569;font-size:14px">${n === 1 ? '1 job matches' : `${n} jobs match`} your profile.</p></td></tr>
    ${rows}
    ${more > 0 ? `<tr><td style="padding-top:14px"><a href="${esc(webUrl('/notifications'))}" style="color:#4338ca;font-size:14px">See ${more} more</a></td></tr>` : ''}
    <tr><td style="padding-top:20px;color:#94a3b8;font-size:12px">You get this because you turned on email alerts. <a href="${esc(webUrl('/settings'))}" style="color:#94a3b8">Change settings</a> &middot; <a href="${esc(unsub)}" style="color:#94a3b8">Unsubscribe</a></td></tr>
  </table></td></tr></table></body></html>`;
  return { to, subject, text, html, headers: { 'List-Unsubscribe': `<${unsub}>` } };
}

export function resetEmail(to: string, token: string): Mail {
  const link = webUrl(`/reset?token=${encodeURIComponent(token)}`);
  return {
    to, subject: 'Reset your iSearch password',
    text: `Someone asked to reset the password for your iSearch account.\n\nSet a new password (the link works for 1 hour):\n${link}\n\nIf this wasn't you, ignore this email: your password stays the same.`,
    html: `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;background:#f8fafc;padding:24px"><div style="max-width:520px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px">
      <div style="font-size:20px;font-weight:800">iSearch</div><h1 style="font-size:20px">Reset your password</h1>
      <p style="color:#475569">Someone asked to reset the password for your account. This link works for 1 hour.</p>
      <p><a href="${esc(link)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Set a new password</a></p>
      <p style="color:#94a3b8;font-size:12px">If this wasn't you, ignore this email: your password stays the same.</p></div></body></html>`,
  };
}

export type ReminderItem = { company: string; title: string; status: string; notes: string | null };

export function reminderEmail(to: string, userId: number, items: ReminderItem[]): Mail {
  const unsub = webUrl(`/unsubscribe?token=${encodeURIComponent(makeUnsubToken(userId))}`);
  const tracker = webUrl('/tracker');
  const n = items.length;
  const subject = n === 1 ? `Reminder: ${items[0].title} at ${items[0].company}` : `${n} application reminders`;
  const snippet = (s: string | null) => (s ? s.replace(/\s+/g, ' ').slice(0, 140) : '');
  const text = [
    'You asked iSearch to remind you about:', '',
    ...items.flatMap((i) => [`${i.title} at ${i.company} (${i.status})`, ...(snippet(i.notes) ? [`  Notes: ${snippet(i.notes)}`] : []), '']),
    `Open your tracker: ${tracker}`, `Stop emails: ${unsub}`,
  ].join('\n');
  const rows = items.map((i) => `<tr><td style="padding:12px 0;border-bottom:1px solid #e2e8f0"><b style="color:#0f172a">${esc(i.title)}</b>
    <div style="color:#475569;font-size:14px">${esc(i.company)} &middot; ${esc(i.status)}</div>
    ${snippet(i.notes) ? `<div style="color:#64748b;font-size:13px;margin-top:4px">${esc(snippet(i.notes))}</div>` : ''}</td></tr>`).join('');
  const html = `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;background:#f8fafc;padding:24px"><div style="max-width:520px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:28px">
    <div style="font-size:20px;font-weight:800">iSearch</div><h1 style="font-size:20px">Application reminder</h1>
    <p style="color:#475569;margin:0 0 8px">You asked to be reminded about ${n === 1 ? 'this application' : 'these applications'}.</p>
    <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
    <p><a href="${esc(tracker)}" style="display:inline-block;background:#4f46e5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">Open tracker</a></p>
    <p style="color:#94a3b8;font-size:12px"><a href="${esc(unsub)}" style="color:#94a3b8">Stop emails</a></p></div></body></html>`;
  return { to, subject, text, html, headers: { 'List-Unsubscribe': `<${unsub}>` } };
}
