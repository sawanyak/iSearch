import { query } from '../db.js';
import { sendMail } from './mail.js';
import { reminderEmail, type ReminderItem } from './templates.js';

/** Statuses where a follow-up still makes sense. A reminder on a rejected or withdrawn application is just noise. */
const OPEN = ['saved', 'applied', 'interview'];

/**
 * Email people about application reminders that have come due. One email per person for everything due.
 * People who turned email off still see due reminders in the tracker; nothing is sent to them.
 */
export async function sendDueReminders(): Promise<{ due: number; emails: number; failed: number }> {
  const out = { due: 0, emails: 0, failed: 0 };

  // A reminder that is days overdue (for example after a long outage) is stale: show it in the app, do not email it.
  await query(`update applications set reminder_sent_at = now() where reminder_sent_at is null and reminder_at < now() - interval '3 days'`);

  const { rows } = await query<{ id: number; user_id: number; email: string; notify_email: boolean; company_name: string; job_title: string; status: string; notes: string | null }>(
    `select a.id, a.user_id, u.email, coalesce(p.notify_email, true) as notify_email, a.company_name, a.job_title, a.status, a.notes
     from applications a join users u on u.id = a.user_id left join profiles p on p.user_id = a.user_id
     where a.reminder_at <= now() and a.reminder_sent_at is null order by a.user_id, a.reminder_at`);
  out.due = rows.length;

  const byUser = new Map<number, typeof rows>();
  for (const r of rows) byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r]);

  for (const [userId, list] of byUser) {
    const live = list.filter((r) => OPEN.includes(r.status));
    const skip = list.filter((r) => !OPEN.includes(r.status) || !list[0].notify_email).map((r) => r.id);
    const toSend = list[0].notify_email ? live : [];
    if (skip.length) await query('update applications set reminder_sent_at = now() where id = any($1)', [skip]);
    if (!toSend.length) continue;
    const items: ReminderItem[] = toSend.map((r) => ({ company: r.company_name, title: r.job_title, status: r.status, notes: r.notes }));
    try {
      await sendMail(reminderEmail(list[0].email, userId, items));
      await query('update applications set reminder_sent_at = now() where id = any($1)', [toSend.map((r) => r.id)]);
      out.emails++;
    } catch (e: any) {
      out.failed++; // stays unsent, retried next hour
      console.error(`Reminder email to user ${userId} failed: ${e?.message ?? e}`);
    }
  }
  return out;
}
