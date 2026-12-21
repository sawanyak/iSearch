import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool, query } from '../src/db.js';
import { setMailer, type Mail } from '../src/notify/mail.js';
import { sendDueReminders } from '../src/notify/reminders.js';

const app = createApp();
const stamp = Date.now();
const mails: Mail[] = [];
let failSends = false;
setMailer(async (m) => {
  if (failSends) throw new Error('smtp down');
  mails.push(m);
});

let companyId = 0;
let jobId = 0;
let job2Id = 0;
const userIds: number[] = [];

async function login(tag: string) {
  const email = `${tag}${stamp}@example.test`;
  const agent = request.agent(app);
  const reg = await agent.post('/api/v1/auth/register').send({ email, password: 'longenough1' });
  userIds.push(reg.body.id);
  return { agent, id: reg.body.id as number, email };
}
const mine = () => mails.filter((m) => m.to.endsWith(`${stamp}@example.test`));

beforeAll(async () => {
  const c = await query<{ id: number }>(`insert into companies (name, slug) values ('Tracker Test Co', $1) returning id`, [`tracker-test-${stamp}`]);
  companyId = c.rows[0].id;
  const ins = (ext: string, title: string) =>
    query<{ id: number }>(
      `insert into jobs (company_id, external_id, title, apply_url) values ($1,$2,$3,'https://x.example/apply') returning id`,
      [companyId, `t-${stamp}-${ext}`, title],
    );
  jobId = (await ins('a', 'Tracker Backend Intern')).rows[0].id;
  job2Id = (await ins('b', 'Tracker QA Intern')).rows[0].id;
});
afterAll(async () => {
  await query('delete from users where id = any($1)', [userIds]);
  await query('delete from companies where id = $1', [companyId]);
  setMailer(null);
  await pool.end();
});
beforeEach(() => {
  mails.length = 0;
  failSends = false;
});

describe('applications API', () => {
  it('requires login', async () => {
    expect((await request(app).get('/api/v1/applications')).status).toBe(401);
    expect((await request(app).post('/api/v1/applications').send({ job_id: jobId })).status).toBe(401);
  });

  it('tracks a job: copies its details, defaults to saved, blocks duplicates', async () => {
    const u = await login('trk1');
    const r = await u.agent.post('/api/v1/applications').send({ job_id: jobId });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ job_id: jobId, company_name: 'Tracker Test Co', job_title: 'Tracker Backend Intern', status: 'saved', applied_at: null, job_status: 'active' });
    const dup = await u.agent.post('/api/v1/applications').send({ job_id: jobId });
    expect(dup.status).toBe(409);
    expect(dup.body.id).toBe(r.body.id);
    expect((await u.agent.post('/api/v1/applications').send({ job_id: 99999999 })).status).toBe(404);
    expect((await u.agent.get('/api/v1/applications/by-job')).body.items).toEqual([{ job_id: jobId, id: r.body.id, status: 'saved' }]);
  });

  it('marking a job as applied straight away stamps the date', async () => {
    const u = await login('trk2');
    const r = await u.agent.post('/api/v1/applications').send({ job_id: jobId, status: 'applied' });
    expect(r.body.status).toBe('applied');
    expect(r.body.applied_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('creates a manual application and rejects bad input', async () => {
    const u = await login('trk3');
    const ok = await u.agent.post('/api/v1/applications').send({ company_name: 'Elsewhere Ltd', job_title: 'Dev', apply_url: 'https://e.example/j', applied_at: '2026-11-30', notes: 'Referred by a friend' });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ job_id: null, status: 'applied', applied_at: '2026-11-30', notes: 'Referred by a friend' });
    for (const bad of [
      { company_name: '', job_title: 'Dev' },
      { company_name: 'X', job_title: 'Dev', apply_url: 'javascript:alert(1)' },
      { company_name: 'X', job_title: 'Dev', status: 'hired' },
      { company_name: 'X', job_title: 'Dev', applied_at: 'yesterday' },
      { company_name: 'X', job_title: 'D'.repeat(201) },
      {},
    ])
      expect((await u.agent.post('/api/v1/applications').send(bad)).status).toBe(400);
  });

  it('records status history and fills the applied date when moving past "saved"', async () => {
    const u = await login('trk4');
    const a = (await u.agent.post('/api/v1/applications').send({ job_id: jobId })).body;
    expect((await u.agent.patch(`/api/v1/applications/${a.id}`).send({ status: 'applied' })).body.applied_at).toMatch(/^\d{4}-/);
    await u.agent.patch(`/api/v1/applications/${a.id}`).send({ status: 'applied' }); // no change: no new event
    await u.agent.patch(`/api/v1/applications/${a.id}`).send({ status: 'interview' });
    await u.agent.patch(`/api/v1/applications/${a.id}`).send({ notes: 'Round 2 on Friday' });
    const d = await u.agent.get(`/api/v1/applications/${a.id}`);
    expect(d.body.events.map((e: any) => e.status)).toEqual(['saved', 'applied', 'interview']);
    expect(d.body).toMatchObject({ status: 'interview', notes: 'Round 2 on Friday' });
  });

  it('validates updates', async () => {
    const u = await login('trk5');
    const a = (await u.agent.post('/api/v1/applications').send({ job_id: jobId })).body;
    for (const bad of [{}, { status: 'nope' }, { apply_url: 'ftp://x' }, { reminder_at: 'tomorrow' }, { applied_at: '31/12/2026' }, { notes: 'x'.repeat(5001) }])
      expect((await u.agent.patch(`/api/v1/applications/${a.id}`).send(bad)).status).toBe(400);
    expect((await u.agent.patch('/api/v1/applications/abc').send({ status: 'applied' })).status).toBe(400);
  });

  it('keeps one person\'s applications invisible and untouchable to another', async () => {
    const a = await login('own1');
    const b = await login('own2');
    const app1 = (await a.agent.post('/api/v1/applications').send({ job_id: jobId })).body;
    expect((await b.agent.get(`/api/v1/applications/${app1.id}`)).status).toBe(404);
    expect((await b.agent.patch(`/api/v1/applications/${app1.id}`).send({ status: 'offer' })).status).toBe(404);
    expect((await b.agent.delete(`/api/v1/applications/${app1.id}`)).status).toBe(404);
    expect((await b.agent.get('/api/v1/applications')).body.items).toEqual([]);
    expect((await a.agent.get(`/api/v1/applications/${app1.id}`)).body.status).toBe('saved'); // untouched
    expect((await b.agent.post('/api/v1/applications').send({ job_id: jobId })).status).toBe(201); // b can track the same job
  });

  it('lists newest-updated first, filters by status, and deletes', async () => {
    const u = await login('trk6');
    const first = (await u.agent.post('/api/v1/applications').send({ job_id: jobId })).body;
    const second = (await u.agent.post('/api/v1/applications').send({ job_id: job2Id, status: 'applied' })).body;
    await u.agent.patch(`/api/v1/applications/${first.id}`).send({ notes: 'touch' });
    expect((await u.agent.get('/api/v1/applications')).body.items.map((x: any) => x.id)).toEqual([first.id, second.id]);
    expect((await u.agent.get('/api/v1/applications?status=applied')).body.items.map((x: any) => x.id)).toEqual([second.id]);
    expect((await u.agent.get('/api/v1/applications?status=bogus')).status).toBe(400);
    expect((await u.agent.delete(`/api/v1/applications/${first.id}`)).status).toBe(204);
    expect((await u.agent.get(`/api/v1/applications/${first.id}`)).status).toBe(404);
    expect((await query('select 1 from application_events where application_id = $1', [first.id])).rowCount).toBe(0); // history goes with it
  });

  it('keeps the application, and its details, when the job disappears or expires', async () => {
    const u = await login('trk7');
    const c = (await query<{ id: number }>(`insert into jobs (company_id, external_id, title, apply_url) values ($1,$2,'Short Lived','https://x.example/z') returning id`, [companyId, `t-${stamp}-gone`])).rows[0].id;
    const a = (await u.agent.post('/api/v1/applications').send({ job_id: c })).body;
    await query(`update jobs set status = 'expired' where id = $1`, [c]);
    expect((await u.agent.get(`/api/v1/applications/${a.id}`)).body.job_status).toBe('expired');
    await query('delete from jobs where id = $1', [c]);
    const after = (await u.agent.get(`/api/v1/applications/${a.id}`)).body;
    expect(after).toMatchObject({ job_id: null, job_title: 'Short Lived', company_name: 'Tracker Test Co', job_status: null });
  });
});

describe('reminders', () => {
  const past = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();

  async function withReminder(tag: string, patchBody: Record<string, unknown> = {}, notifyEmail = true) {
    const u = await login(tag);
    await query('update profiles set notify_email = $2 where user_id = $1', [u.id, notifyEmail]);
    const a = (await u.agent.post('/api/v1/applications').send({ company_name: 'Rem Co', job_title: `Role ${tag}`, status: 'applied', notes: 'Ask about <b>feedback</b>' })).body;
    await u.agent.patch(`/api/v1/applications/${a.id}`).send({ reminder_at: past(), ...patchBody });
    return { ...u, appId: a.id as number };
  }

  it('emails one reminder per person for everything due, escapes content, and only once', async () => {
    const u = await withReminder('rem1');
    const second = (await u.agent.post('/api/v1/applications').send({ company_name: 'Other Co', job_title: 'Second role' })).body;
    await u.agent.patch(`/api/v1/applications/${second.id}`).send({ reminder_at: past() });
    const r = await sendDueReminders();
    expect(r.failed).toBe(0);
    const m = mine().filter((x) => x.to === u.email);
    expect(m).toHaveLength(1);
    expect(m[0].subject).toBe('2 application reminders');
    expect(m[0].html).not.toContain('<b>feedback</b>');
    expect(m[0].html).toContain('&lt;b&gt;feedback&lt;/b&gt;');
    expect(m[0].text).toContain('/tracker');
    mails.length = 0;
    await sendDueReminders();
    expect(mine().filter((x) => x.to === u.email)).toHaveLength(0); // already sent
  });

  it('does not email reminders that are in the future', async () => {
    const u = await withReminder('rem2', { reminder_at: new Date(Date.now() + 86400000).toISOString() });
    await sendDueReminders();
    expect(mine().some((x) => x.to === u.email)).toBe(false);
  });

  it('skips closed applications and people who turned email off, without retrying forever', async () => {
    const closed = await withReminder('rem3', { status: 'rejected' });
    const noMail = await withReminder('rem4', {}, false);
    await sendDueReminders();
    expect(mine().some((x) => x.to === closed.email || x.to === noMail.email)).toBe(false);
    const rows = await query('select reminder_sent_at from applications where id = any($1)', [[closed.appId, noMail.appId]]);
    expect(rows.rows.every((r) => r.reminder_sent_at)).toBe(true);
  });

  it('retries after a failed send, and changing the reminder time re-arms it', async () => {
    const u = await withReminder('rem5');
    failSends = true;
    expect((await sendDueReminders()).failed).toBeGreaterThan(0);
    failSends = false;
    await sendDueReminders();
    expect(mine().filter((x) => x.to === u.email)).toHaveLength(1);
    await u.agent.patch(`/api/v1/applications/${u.appId}`).send({ reminder_at: past() });
    mails.length = 0;
    await sendDueReminders();
    expect(mine().filter((x) => x.to === u.email)).toHaveLength(1); // new reminder, new email
  });

  it('does not email stale reminders that are days overdue', async () => {
    const u = await withReminder('rem6', { reminder_at: new Date(Date.now() - 5 * 86400000).toISOString() });
    await sendDueReminders();
    expect(mine().some((x) => x.to === u.email)).toBe(false);
  });
});
