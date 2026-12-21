import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool, query } from '../src/db.js';
import { setMailer, type Mail } from '../src/notify/mail.js';
import { backfillForUser, matchJobs, processNewJobs, sendPendingEmails } from '../src/notify/pipeline.js';
import { makeUnsubToken } from '../src/notify/templates.js';

const app = createApp();
const stamp = Date.now();
const mails: Mail[] = [];
let failSends = false;
setMailer(async (m) => { if (failSends) throw new Error('smtp down'); mails.push(m); });

let companyId = 0;
const userIds: number[] = [];
const mine = () => mails.filter((m) => m.to.endsWith(`${stamp}@example.test`));

async function makeUser(tag: string, p: Record<string, unknown> = {}) {
  const email = `${tag}${stamp}@example.test`;
  const u = await query<{ id: number }>(`insert into users (email, password_hash) values ($1,'x') returning id`, [email]);
  const id = u.rows[0].id; userIds.push(id);
  const o = { roles: ['backend developer'], skills: ['node.js', 'sql'], locations: ['colombo'], work_modes: ['hybrid'], job_types: ['internship'],
    notify_in_app: true, notify_email: true, digest_frequency: 'instant', match_threshold: 60, ...p };
  await query(`insert into profiles (user_id, full_name, roles, skills, locations, work_modes, job_types, notify_in_app, notify_email, digest_frequency, match_threshold)
    values ($1,'T',$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [id, o.roles, o.skills, o.locations, o.work_modes, o.job_types, o.notify_in_app, o.notify_email, o.digest_frequency, o.match_threshold]);
  return { id, email };
}
async function makeJob(title: string, o: Record<string, any> = {}) {
  const r = await query<{ id: number }>(
    `insert into jobs (company_id, external_id, title, normalized_role, skills, location, work_mode, job_type, level, apply_url, status)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'https://x.example/apply',$10) returning id`,
    [companyId, `n-${stamp}-${Math.random()}`, title, o.role ?? 'backend developer', o.skills ?? ['node.js', 'sql'], o.loc ?? 'Colombo', o.mode ?? 'hybrid', o.type ?? 'internship', o.level ?? 'intern', o.status ?? 'active']);
  return r.rows[0].id;
}
const notifs = async (userId: number) => (await query('select * from notifications where user_id = $1 order by id', [userId])).rows;

beforeAll(async () => {
  const c = await query<{ id: number }>(`insert into companies (name, slug) values ('Notify Test Co', $1) returning id`, [`notify-test-${stamp}`]);
  companyId = c.rows[0].id;
});
afterAll(async () => {
  await query('delete from companies where id = $1', [companyId]);
  await query('delete from users where id = any($1)', [userIds]);
  setMailer(null);
  await pool.end();
});
beforeEach(() => { mails.length = 0; failSends = false; });

describe('matchJobs', () => {
  it('notifies only people the job fits, once, honouring channel settings', async () => {
    const fit = await makeUser('fit');
    const wrong = await makeUser('wrong', { roles: ['ui/ux designer'], skills: ['figma'], job_types: ['graduate'], work_modes: ['remote'], locations: ['jaffna'] });
    const inAppOnly = await makeUser('inapp', { notify_email: false });
    const emailOnly = await makeUser('emailonly', { notify_in_app: false });
    const picky = await makeUser('picky', { match_threshold: 100, skills: ['node.js'] });
    const job = await makeJob('Backend Developer Intern');

    await matchJobs([job]);
    expect(await notifs(wrong.id)).toHaveLength(0);
    expect(await notifs(picky.id)).toHaveLength(0);
    expect((await notifs(fit.id))[0]).toMatchObject({ job_id: job, in_app: true, email_status: 'pending' });
    expect((await notifs(fit.id))[0].score).toBeGreaterThanOrEqual(90);
    expect((await notifs(inAppOnly.id))[0]).toMatchObject({ in_app: true, email_status: 'none' });
    expect((await notifs(emailOnly.id))[0]).toMatchObject({ in_app: false, email_status: 'pending' });

    await matchJobs([job]); // running again must not duplicate
    expect(await notifs(fit.id)).toHaveLength(1);
  });

  it('ignores expired jobs and people who are not onboarded', async () => {
    const blank = await makeUser('blank', { roles: [] });
    const u = await makeUser('okuser');
    const expired = await makeJob('Backend Developer Intern', { status: 'expired' });
    await matchJobs([expired]);
    expect(await notifs(u.id)).toHaveLength(0);
    expect(await notifs(blank.id)).toHaveLength(0);
  });
});

describe('sendPendingEmails', () => {
  it('sends one email per person listing all their matches, escapes HTML, includes unsubscribe', async () => {
    const u = await makeUser('batch');
    const a = await makeJob('Backend Developer <script>alert(1)</script> Intern');
    const b = await makeJob('Backend Developer Intern II');
    await matchJobs([a, b]);
    const r = await sendPendingEmails('instant');
    expect(r.failed).toBe(0);
    const m = mine().filter((x) => x.to === u.email);
    expect(m).toHaveLength(1);
    expect(m[0].subject).toBe('2 new jobs match your profile');
    expect(m[0].html).not.toContain('<script>');
    expect(m[0].html).toContain('&lt;script&gt;');
    expect(m[0].text).toContain('/unsubscribe?token=');
    expect(m[0].headers?.['List-Unsubscribe']).toMatch(/^<http/);
    expect((await notifs(u.id)).every((n) => n.email_status === 'sent' && n.email_sent_at)).toBe(true);
    mails.length = 0;
    await sendPendingEmails('instant'); // nothing left to send
    expect(mine().filter((x) => x.to === u.email)).toHaveLength(0);
  });

  it('keeps failed emails pending and retries them later', async () => {
    const u = await makeUser('retry');
    await matchJobs([await makeJob('Backend Developer Intern R')]);
    failSends = true;
    const bad = await sendPendingEmails('instant');
    expect(bad.failed).toBeGreaterThan(0);
    expect((await notifs(u.id))[0].email_status).toBe('pending');
    failSends = false;
    await sendPendingEmails('instant');
    expect(mine().some((x) => x.to === u.email)).toBe(true);
    expect((await notifs(u.id))[0].email_status).toBe('sent');
  });

  it('holds daily-digest people back until the digest runs', async () => {
    const u = await makeUser('daily', { digest_frequency: 'daily' });
    await matchJobs([await makeJob('Backend Developer Intern D')]);
    await sendPendingEmails('instant');
    expect(mine().some((x) => x.to === u.email)).toBe(false);
    await sendPendingEmails('daily');
    const m = mine().find((x) => x.to === u.email)!;
    expect(m.text).toContain('Your daily iSearch digest');
  });

  it('does not email about a job that expired before sending', async () => {
    const u = await makeUser('gone');
    const j = await makeJob('Backend Developer Intern G');
    await matchJobs([j]);
    await query(`update jobs set status = 'expired' where id = $1`, [j]);
    await sendPendingEmails('instant');
    expect(mine().some((x) => x.to === u.email)).toBe(false);
    expect((await notifs(u.id))[0].email_status).toBe('none');
  });

  it('gives up on emails stuck for more than 3 days', async () => {
    const u = await makeUser('stuck');
    await matchJobs([await makeJob('Backend Developer Intern S')]);
    await query(`update notifications set created_at = now() - interval '4 days' where user_id = $1`, [u.id]);
    failSends = true;
    await sendPendingEmails('instant');
    expect((await notifs(u.id))[0].email_status).toBe('failed');
  });
});

describe('backfill and processNewJobs', () => {
  it('shows existing matches in-app without queueing any email', async () => {
    await makeJob('Backend Developer Intern B1');
    const u = await makeUser('backfill');
    expect(await backfillForUser(u.id)).toBeGreaterThan(0);
    const n = await notifs(u.id);
    expect(n.every((x) => x.in_app && x.email_status === 'none')).toBe(true);
  });

  it('matches and emails in one step', async () => {
    const u = await makeUser('combo');
    const r = await processNewJobs([await makeJob('Backend Developer Intern C')]);
    expect(r.matched).toBeGreaterThan(0);
    expect(mine().some((x) => x.to === u.email)).toBe(true);
  });
});

describe('notification and feed routes', () => {
  async function login(tag: string) {
    const email = `${tag}${stamp}@example.test`;
    const agent = request.agent(app);
    const reg = await agent.post('/api/v1/auth/register').send({ email, password: 'longenough1' });
    userIds.push(reg.body.id);
    return { agent, id: reg.body.id as number, email };
  }
  const profileBody = { full_name: 'Route User', university: null, graduation_year: 2027, experience_level: 'intern', roles: ['backend developer'], skills: ['node.js', 'sql'],
    locations: ['colombo'], work_modes: ['hybrid'], job_types: ['internship'], notify_in_app: true, notify_email: true, digest_frequency: 'instant', match_threshold: 60 };

  it('requires login', async () => {
    expect((await request(app).get('/api/v1/notifications')).status).toBe(401);
    expect((await request(app).get('/api/v1/jobs/recommended')).status).toBe(401);
  });

  it('saving a profile fills the bell and the recommended feed; read state is per person', async () => {
    await makeJob('Backend Developer Intern Feed');
    const a = await login('routea'); const b = await login('routeb');
    expect((await a.agent.get('/api/v1/jobs/recommended')).body.needsProfile).toBe(true);
    expect((await a.agent.put('/api/v1/profile').send(profileBody)).status).toBe(200);
    await b.agent.put('/api/v1/profile').send(profileBody);

    const list = await a.agent.get('/api/v1/notifications');
    expect(list.body.unread).toBeGreaterThan(0);
    // Other jobs may be in the database (a dev database has demo jobs), so find this test's own.
    const first = list.body.items.find((n: any) => n.company_name === 'Notify Test Co') ?? list.body.items[0];
    expect(first).toMatchObject({ company_name: 'Notify Test Co' });
    expect(first.reasons.length).toBeGreaterThan(0);

    expect((await b.agent.post(`/api/v1/notifications/${first.id}/read`)).status).toBe(404); // someone else's
    expect((await a.agent.post(`/api/v1/notifications/${first.id}/read`)).status).toBe(204);
    expect((await a.agent.get('/api/v1/notifications/unread-count')).body.unread).toBe(list.body.unread - 1);
    expect((await a.agent.post('/api/v1/notifications/read-all')).status).toBe(204);
    expect((await a.agent.get('/api/v1/notifications/unread-count')).body.unread).toBe(0);
    expect((await b.agent.get('/api/v1/notifications/unread-count')).body.unread).toBeGreaterThan(0);

    const feed = await a.agent.get('/api/v1/jobs/recommended');
    expect(feed.status).toBe(200);
    expect(feed.body.items.length).toBeGreaterThan(0);
    expect(feed.body.items[0]).toHaveProperty('score');
    expect(feed.body.items[0]).not.toHaveProperty('normalized_role');
  });

  it('unsubscribes with a valid token only', async () => {
    const u = await makeUser('unsub');
    await matchJobs([await makeJob('Backend Developer Intern U')]);
    expect((await request(app).post('/api/v1/notifications/unsubscribe').send({ token: 'garbage-garbage' })).status).toBe(400);
    expect((await request(app).post('/api/v1/notifications/unsubscribe').send({ token: makeUnsubToken(u.id) })).status).toBe(200);
    const p = await query('select notify_email from profiles where user_id = $1', [u.id]);
    expect(p.rows[0].notify_email).toBe(false);
    expect((await notifs(u.id)).every((n) => n.email_status !== 'pending')).toBe(true);
  });
});

describe('password reset', () => {
  const tokenFrom = (m: Mail) => /reset\?token=([a-f0-9]+)/.exec(m.text)![1];

  it('emails a one-time link, accepts a new password once, and then the old password stops working', async () => {
    const email = `reset${stamp}@example.test`;
    const reg = await request(app).post('/api/v1/auth/register').send({ email, password: 'oldpassword1' });
    userIds.push(reg.body.id);

    expect((await request(app).post('/api/v1/auth/forgot').send({ email })).status).toBe(200);
    await new Promise((r) => setTimeout(r, 100)); // the email is sent after the response
    const m = mails.find((x) => x.to === email)!;
    expect(m.subject).toMatch(/Reset/);
    const token = tokenFrom(m);
    const stored = await query('select token_hash from password_resets where user_id = $1', [reg.body.id]);
    expect(stored.rows[0].token_hash).not.toContain(token); // only a hash is stored

    expect((await request(app).post('/api/v1/auth/reset').send({ token, password: 'short' })).status).toBe(400);
    const ok = await request(app).post('/api/v1/auth/reset').send({ token, password: 'brandnewpass1' });
    expect(ok.status).toBe(200);
    expect(String(ok.headers['set-cookie'])).toMatch(/HttpOnly/i);
    expect((await request(app).post('/api/v1/auth/reset').send({ token, password: 'anotherpass12' })).status).toBe(400); // single use
    expect((await request(app).post('/api/v1/auth/login').send({ email, password: 'oldpassword1' })).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/login').send({ email, password: 'brandnewpass1' })).status).toBe(200);
  });

  it('rejects expired tokens and gives the same answer for unknown emails without sending anything', async () => {
    const email = `reset2${stamp}@example.test`;
    const reg = await request(app).post('/api/v1/auth/register').send({ email, password: 'oldpassword1' });
    userIds.push(reg.body.id);
    await request(app).post('/api/v1/auth/forgot').send({ email });
    await new Promise((r) => setTimeout(r, 100));
    const token = tokenFrom(mails.find((x) => x.to === email)!);
    await query(`update password_resets set expires_at = now() - interval '1 minute' where user_id = $1`, [reg.body.id]);
    expect((await request(app).post('/api/v1/auth/reset').send({ token, password: 'brandnewpass1' })).status).toBe(400);

    mails.length = 0;
    const unknown = await request(app).post('/api/v1/auth/forgot').send({ email: `nobody${stamp}@example.test` });
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual({ ok: true });
    await new Promise((r) => setTimeout(r, 100));
    expect(mails).toHaveLength(0);
  });
});
