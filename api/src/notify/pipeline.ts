import { query } from '../db.js';
import { scoreJob, type MatchJob, type MatchProfile } from './matching.js';
import { sendMail } from './mail.js';
import { jobAlertEmail, type AlertItem } from './templates.js';

type ProfileRow = MatchProfile & { user_id: number; notify_in_app: boolean; notify_email: boolean; match_threshold: number; email: string };
type JobRow = MatchJob & { id: number };

const JOB_COLS = 'j.id, j.title, j.normalized_role, j.skills, j.location, j.work_mode, j.job_type, j.level';
const PROFILE_SQL = `select p.user_id, u.email, p.roles, p.skills, p.locations, p.work_modes, p.job_types, p.experience_level,
  p.notify_in_app, p.notify_email, p.match_threshold
  from profiles p join users u on u.id = p.user_id where cardinality(p.roles) > 0`;

/** Score freshly added jobs against every onboarded profile and record a notification for each good match. */
export async function matchJobs(jobIds: number[]): Promise<number> {
  if (!jobIds.length) return 0;
  const jobs = await query<JobRow>(
    `select ${JOB_COLS} from jobs j join companies c on c.id = j.company_id where j.id = any($1) and j.status = 'active' and c.active`, [jobIds]);
  const profiles = await query<ProfileRow>(`${PROFILE_SQL} and (p.notify_in_app or p.notify_email)`);
  let created = 0;
  for (const p of profiles.rows) {
    for (const j of jobs.rows) {
      const m = scoreJob(p, j);
      if (m.score < p.match_threshold) continue;
      const r = await query(
        `insert into notifications (user_id, job_id, score, reasons, in_app, email_status)
         values ($1,$2,$3,$4,$5,$6) on conflict (user_id, job_id) do nothing`,
        [p.user_id, j.id, m.score, m.reasons, p.notify_in_app, p.notify_email ? 'pending' : 'none']);
      created += r.rowCount ?? 0;
    }
  }
  return created;
}

/**
 * When someone finishes or changes their profile, show them current matches from the last 30 days in the app.
 * No emails are queued: they should not receive a burst of old jobs.
 */
export async function backfillForUser(userId: number, limit = 20): Promise<number> {
  const prof = await query<ProfileRow>(`${PROFILE_SQL} and p.user_id = $1`, [userId]);
  const p = prof.rows[0];
  if (!p) return 0;
  const jobs = await query<JobRow>(
    `select ${JOB_COLS} from jobs j join companies c on c.id = j.company_id
     where j.status = 'active' and c.active and (j.valid_through is null or j.valid_through > now())
       and j.first_seen_at > now() - interval '30 days' order by j.first_seen_at desc limit 500`);
  const best = jobs.rows.map((j) => ({ j, m: scoreJob(p, j) })).filter((x) => x.m.score >= p.match_threshold)
    .sort((a, b) => b.m.score - a.m.score).slice(0, limit);
  let created = 0;
  for (const { j, m } of best) {
    const r = await query(
      `insert into notifications (user_id, job_id, score, reasons, in_app, email_status) values ($1,$2,$3,$4,true,'none')
       on conflict (user_id, job_id) do nothing`, [userId, j.id, m.score, m.reasons]);
    created += r.rowCount ?? 0;
  }
  return created;
}

const MAX_ITEMS_PER_EMAIL = 10;

/** Send pending match emails: one email per person, batching all of their pending matches. */
export async function sendPendingEmails(frequency: 'instant' | 'daily'): Promise<{ users: number; emails: number; failed: number }> {
  // Give up on anything that has been stuck for days (for example a long mail outage).
  await query(`update notifications set email_status = 'failed' where email_status = 'pending' and created_at < now() - interval '3 days'`);

  const users = await query<{ user_id: number; email: string }>(
    `select distinct n.user_id, u.email from notifications n join users u on u.id = n.user_id
     join profiles p on p.user_id = n.user_id
     where n.email_status = 'pending' and p.notify_email and p.digest_frequency = $1`, [frequency]);
  const out = { users: users.rowCount ?? 0, emails: 0, failed: 0 };

  for (const u of users.rows) {
    const rows = await query<{ id: number; job_id: number; title: string; company: string; location: string | null; score: number; reasons: string[]; active: boolean }>(
      `select n.id, n.job_id, j.title, c.name as company, j.location, n.score, n.reasons,
              (j.status = 'active' and (j.valid_through is null or j.valid_through > now())) as active
       from notifications n join jobs j on j.id = n.job_id join companies c on c.id = j.company_id
       where n.user_id = $1 and n.email_status = 'pending' order by n.score desc, n.id`, [u.user_id]);
    const live = rows.rows.filter((r) => r.active);
    const dead = rows.rows.filter((r) => !r.active).map((r) => r.id);
    if (dead.length) await query(`update notifications set email_status = 'none' where id = any($1)`, [dead]);
    if (!live.length) continue;

    const items: AlertItem[] = live.slice(0, MAX_ITEMS_PER_EMAIL).map((r) => ({
      jobId: r.job_id, title: r.title, company: r.company, location: r.location, score: r.score, reasons: r.reasons }));
    try {
      await sendMail(jobAlertEmail(u.email, u.user_id, items, { digest: frequency === 'daily', total: live.length }));
      await query(`update notifications set email_status = 'sent', email_sent_at = now() where id = any($1)`, [live.map((r) => r.id)]);
      out.emails++;
    } catch (e: any) {
      out.failed++; // stays 'pending' and is retried on the next run
      console.error(`Email to user ${u.user_id} failed: ${e?.message ?? e}`);
    }
  }
  return out;
}

/** After an ingestion run: match the new jobs, then send instant alerts. */
export async function processNewJobs(jobIds: number[]) {
  const matched = await matchJobs(jobIds);
  const mail = await sendPendingEmails('instant');
  return { matched, ...mail };
}
