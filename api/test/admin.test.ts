import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { pool, query } from '../src/db.js';
import { setMailer } from '../src/notify/mail.js';
import { setAdminHttp } from '../src/routes/admin.js';
import { PoliteHttp } from '../src/ingest/http.js';
import { fakeHttp } from './helpers.js';

const app = createApp();
const stamp = Date.now();
const userIds: number[] = [];
const companyIds: number[] = [];
setMailer(async () => {});

async function login(tag: string, admin = false) {
  const email = `${tag}${stamp}@example.test`;
  const agent = request.agent(app);
  const reg = await agent.post('/api/v1/auth/register').send({ email, password: 'longenough1' });
  userIds.push(reg.body.id);
  if (admin) await query('update users set is_admin = true where id = $1', [reg.body.id]); // takes effect at once: admin status is read per request
  return { agent, id: reg.body.id as number, email };
}

let admin: Awaited<ReturnType<typeof login>>;
let plain: Awaited<ReturnType<typeof login>>;
beforeAll(async () => { admin = await login('adm', true); plain = await login('plain'); });
afterAll(async () => {
  await query('delete from users where id = any($1)', [userIds]);
  await query('delete from companies where id = any($1)', [companyIds]);
  setAdminHttp(null); setMailer(null);
  await pool.end();
});

const GH = (t: string) => `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`;
const ghBody = (...ids: number[]) => ({ body: JSON.stringify({ jobs: ids.map((id) => ({ id, title: `Admin Test Role ${id}`, absolute_url: `https://x.example/${id}`, location: { name: 'Colombo' }, content: '' })) }) });

async function newCompany(name: string, extra: Record<string, unknown> = {}) {
  const r = await admin.agent.post('/api/v1/admin/companies').send({ name, ...extra });
  companyIds.push(r.body.id);
  return r;
}

describe('admin access', () => {
  const calls: [string, string][] = [
    ['get', '/stats'], ['get', '/companies'], ['post', '/companies'], ['patch', '/companies/1'], ['post', '/companies/1/detect'],
    ['post', '/companies/1/sources'], ['get', '/sources'], ['patch', '/sources/1'], ['delete', '/sources/1'], ['post', '/sources/1/run'], ['get', '/sources/1/runs'],
  ];
  it('rejects signed-out visitors on every admin route', async () => {
    for (const [m, p] of calls) expect((await (request(app) as any)[m](`/api/v1/admin${p}`).send({})).status, `${m} ${p}`).toBe(401);
  });
  it('rejects ordinary users on every admin route', async () => {
    for (const [m, p] of calls) expect((await (plain.agent as any)[m](`/api/v1/admin${p}`).send({})).status, `${m} ${p}`).toBe(403);
  });
  it('exposes the admin flag on /me only to its owner', async () => {
    expect((await admin.agent.get('/api/v1/auth/me')).body.is_admin).toBe(true);
    expect((await plain.agent.get('/api/v1/auth/me')).body.is_admin).toBe(false);
  });
  it('revokes admin rights immediately, without waiting for the session to expire', async () => {
    const tmp = await login('tmpadm', true);
    expect((await tmp.agent.get('/api/v1/admin/stats')).status).toBe(200);
    await query('update users set is_admin = false where id = $1', [tmp.id]);
    expect((await tmp.agent.get('/api/v1/admin/stats')).status).toBe(403);
  });
});

describe('admin: companies', () => {
  it('creates a company with a unique slug and rejects bad input', async () => {
    const a = await newCompany(`Admin Test Co ${stamp}`, { website: 'https://a.example' });
    const b = await newCompany(`Admin Test Co ${stamp}`);
    expect(a.status).toBe(201);
    expect(b.body.slug).toBe(`${a.body.slug}-2`);
    for (const bad of [{ name: '' }, { name: 'X', website: 'javascript:alert(1)' }, { name: 'X', careers_url: 'not a url' }, {}])
      expect((await admin.agent.post('/api/v1/admin/companies').send(bad)).status).toBe(400);
  });

  it('edits, verifies, hides and re-shows a company, and the public directory follows', async () => {
    const c = await newCompany(`Admin Visible ${stamp}`);
    const url = `/api/v1/admin/companies/${c.body.id}`;
    expect((await request(app).get(`/api/v1/companies/${c.body.slug}`)).status).toBe(200);
    expect((await admin.agent.patch(url).send({ verified: true, careers_url: 'https://c.example/careers', review_note: 'checked by hand' })).status).toBe(200);
    const row = (await admin.agent.get(`/api/v1/admin/companies?q=Admin Visible ${stamp}`)).body.items[0];
    expect(row).toMatchObject({ verified: true, careers_url: 'https://c.example/careers', review_note: 'checked by hand', sources: 0 });
    await admin.agent.patch(url).send({ active: false });
    expect((await request(app).get(`/api/v1/companies/${c.body.slug}`)).status).toBe(404);
    expect((await admin.agent.get(`/api/v1/admin/companies?filter=inactive&q=Admin Visible ${stamp}`)).body.total).toBe(1);
    await admin.agent.patch(url).send({ active: true });
    expect((await request(app).get(`/api/v1/companies/${c.body.slug}`)).status).toBe(200);
  });

  it('refuses bad edits and cannot be used to change columns it should not', async () => {
    const c = await newCompany(`Admin Edit ${stamp}`);
    const url = `/api/v1/admin/companies/${c.body.id}`;
    for (const bad of [{}, { website: 'ftp://x' }, { verified: 'yes' }, { name: '' }]) expect((await admin.agent.patch(url).send(bad)).status).toBe(400);
    await admin.agent.patch(url).send({ id: 999999, slug: 'hijacked', created_at: '2000-01-01' }).then((r) => expect(r.status).toBe(400)); // unknown keys alone are "nothing to update"
    expect((await admin.agent.patch('/api/v1/admin/companies/99999999').send({ verified: true })).status).toBe(404);
    expect((await admin.agent.patch('/api/v1/admin/companies/abc').send({ verified: true })).status).toBe(400);
  });

  it('lists companies still without a source', async () => {
    const c = await newCompany(`Admin NoSource ${stamp}`);
    const list = (await admin.agent.get(`/api/v1/admin/companies?filter=no_source&q=Admin NoSource ${stamp}`)).body;
    expect(list.items.map((x: any) => x.id)).toEqual([c.body.id]);
    await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/sources`).send({ type: 'greenhouse', url: 'https://boards.greenhouse.io/ns' });
    expect((await admin.agent.get(`/api/v1/admin/companies?filter=no_source&q=Admin NoSource ${stamp}`)).body.total).toBe(0);
  });
});

describe('admin: sources and crawling', () => {
  it('adds a source once, validates it, and refuses unsafe links', async () => {
    const c = await newCompany(`Admin Src ${stamp}`);
    const url = `/api/v1/admin/companies/${c.body.id}/sources`;
    const ok = await admin.agent.post(url).send({ type: 'greenhouse', url: 'https://boards.greenhouse.io/dup' });
    expect(ok.status).toBe(201);
    expect((await admin.agent.post(url).send({ type: 'greenhouse', url: 'https://boards.greenhouse.io/dup' })).status).toBe(409);
    for (const bad of [{ type: 'rss', url: 'https://x.example' }, { type: 'lever', url: 'file:///etc/passwd' }, { type: 'lever', url: 'javascript:1' }, { type: 'lever' }])
      expect((await admin.agent.post(url).send(bad)).status).toBe(400);
    expect((await admin.agent.post('/api/v1/admin/companies/99999999/sources').send({ type: 'lever', url: 'https://x.example/l' })).status).toBe(404);
  });

  it('runs a source on demand, records the run, and shows it in monitoring', async () => {
    const c = await newCompany(`Admin Run ${stamp}`);
    const s = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/sources`).send({ type: 'greenhouse', url: 'https://boards.greenhouse.io/arun' });
    setAdminHttp(() => fakeHttp({ [GH('arun')]: ghBody(1, 2) }).http);
    const run = await admin.agent.post(`/api/v1/admin/sources/${s.body.id}/run`);
    expect(run.status).toBe(200);
    expect(run.body).toMatchObject({ ok: true, found: 2, added: 2 });
    const runs = (await admin.agent.get(`/api/v1/admin/sources/${s.body.id}/runs`)).body.items;
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ found: 2, new_jobs: 2, error: null });
    const src = (await admin.agent.get('/api/v1/admin/sources')).body.items.find((x: any) => x.id === s.body.id);
    expect(src).toMatchObject({ company_name: `Admin Run ${stamp}`, active_jobs: 2 });
    expect(src.last_status).toMatch(/^ok/);
  });

  it('surfaces failing and disabled sources in the problems view', async () => {
    const c = await newCompany(`Admin Fail ${stamp}`);
    const s = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/sources`).send({ type: 'greenhouse', url: 'https://boards.greenhouse.io/afail' });
    setAdminHttp(() => fakeHttp({}).http); // everything 404s
    const run = await admin.agent.post(`/api/v1/admin/sources/${s.body.id}/run`);
    expect(run.status).toBe(200);
    expect(run.body.ok).toBe(false);
    const problems = (await admin.agent.get('/api/v1/admin/sources?problems=1')).body.items;
    expect(problems.find((x: any) => x.id === s.body.id)?.last_status).toMatch(/^error/);
    expect((await admin.agent.get('/api/v1/admin/stats')).body.failing_sources).toBeGreaterThan(0);
  });

  it('will not run a disabled source, and enabling it again works', async () => {
    const c = await newCompany(`Admin Off ${stamp}`);
    const s = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/sources`).send({ type: 'greenhouse', url: 'https://boards.greenhouse.io/aoff' });
    await admin.agent.patch(`/api/v1/admin/sources/${s.body.id}`).send({ enabled: false });
    expect((await admin.agent.post(`/api/v1/admin/sources/${s.body.id}/run`)).status).toBe(409);
    expect((await admin.agent.get('/api/v1/admin/sources?problems=1')).body.items.some((x: any) => x.id === s.body.id)).toBe(true);
    setAdminHttp(() => fakeHttp({ [GH('aoff')]: ghBody(1) }).http);
    await admin.agent.patch(`/api/v1/admin/sources/${s.body.id}`).send({ enabled: true });
    expect((await admin.agent.post(`/api/v1/admin/sources/${s.body.id}/run`)).status).toBe(200);
    expect((await admin.agent.patch(`/api/v1/admin/sources/${s.body.id}`).send({ enabled: 'maybe' })).status).toBe(400);
  });

  it('does not start a second fetch of a source that is already running', async () => {
    const c = await newCompany(`Admin Busy ${stamp}`);
    const s = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/sources`).send({ type: 'greenhouse', url: 'https://boards.greenhouse.io/abusy' });
    // A slow remote server, so the second request arrives while the first is still fetching.
    const slow = new PoliteHttp({
      fetchImpl: (async () => { await new Promise((r) => setTimeout(r, 250)); return new Response(ghBody(1).body); }) as typeof fetch,
      minDelayMs: 0, sleep: async () => {}, userAgent: 'TestBot/1.0',
    });
    setAdminHttp(() => slow);
    const [a, b] = await Promise.all([1, 2].map(() => admin.agent.post(`/api/v1/admin/sources/${s.body.id}/run`)));
    expect([a.status, b.status].sort()).toEqual([200, 409]);
  });

  it('closes a source\'s jobs when the source is deleted', async () => {
    const c = await newCompany(`Admin Del ${stamp}`);
    const s = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/sources`).send({ type: 'greenhouse', url: 'https://boards.greenhouse.io/adel' });
    setAdminHttp(() => fakeHttp({ [GH('adel')]: ghBody(1, 2) }).http);
    await admin.agent.post(`/api/v1/admin/sources/${s.body.id}/run`);
    expect((await request(app).get(`/api/v1/companies/${c.body.slug}`)).body.jobs).toHaveLength(2);
    expect((await admin.agent.delete(`/api/v1/admin/sources/${s.body.id}`)).status).toBe(204);
    expect((await request(app).get(`/api/v1/companies/${c.body.slug}`)).body.jobs).toHaveLength(0);
    expect((await admin.agent.delete(`/api/v1/admin/sources/${s.body.id}`)).status).toBe(404);
  });

  it('finds sources on a company site and adds them', async () => {
    const c = await newCompany(`Admin Detect ${stamp}`, { website: 'https://detect.example/' });
    setAdminHttp(() => fakeHttp({
      'https://detect.example/': { body: '<html><body><a href="https://boards.greenhouse.io/detectco">Careers</a></body></html>', headers: { 'content-type': 'text/html' } },
    }).http);
    const r = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/detect`);
    expect(r.status).toBe(200);
    expect(r.body.sources).toEqual([{ type: 'greenhouse', url: expect.stringContaining('detectco') }]);
    const saved = (await admin.agent.get('/api/v1/admin/sources')).body.items.filter((x: any) => x.company_id === c.body.id);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ type: 'greenhouse', enabled: true });
    await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/detect`); // running it again must not duplicate
    expect((await query('select 1 from company_sources where company_id = $1', [c.body.id])).rowCount).toBe(1);
    const bare = await newCompany(`Admin Bare ${stamp}`);
    expect((await admin.agent.post(`/api/v1/admin/companies/${bare.body.id}/detect`)).status).toBe(422);
  });

  it('renames a company without changing its page address, and rejects an empty name', async () => {
    const c = await newCompany(`Admin Rename ${stamp}`);
    const oldSlug = c.body.slug as string;
    expect((await admin.agent.patch(`/api/v1/admin/companies/${c.body.id}`).send({ name: '   ' })).status).toBe(400);
    expect((await admin.agent.patch(`/api/v1/admin/companies/${c.body.id}`).send({ name: `  Renamed Co ${stamp}  ` })).status).toBe(200);
    const page = await request(app).get(`/api/v1/companies/${oldSlug}`);
    expect(page.status).toBe(200);
    expect(page.body.name).toBe(`Renamed Co ${stamp}`); // trimmed, and the old address still works
    expect(page.body.slug).toBe(oldSlug);
  });

  it('explains a bot-blocked careers site instead of saying nothing was found', async () => {
    const c = await newCompany(`Admin Blocked ${stamp}`, { website: 'https://blocked.example/', careers_url: 'https://blocked.example/careers' });
    setAdminHttp(() => fakeHttp({ 'https://blocked.example/careers': { status: 429, body: '<html>We are verifying your browser</html>', headers: { 'content-type': 'text/html' } } }).http);
    const r = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/detect`);
    expect(r.status).toBe(200);
    expect(r.body.sources).toEqual([]);
    expect(r.body.note).toMatch(/blocks automated visits/);
  });

  it('keeps the saved Workday URL (with its location filter) when the site redirects without it', async () => {
    const saved = 'https://wd5.myworkdaysite.com/recruiting/wdco/site/jobs?locations=abc';
    const c = await newCompany(`Admin Workday ${stamp}`, { website: 'https://wdco.example/', careers_url: saved });
    setAdminHttp(() => fakeHttp({
      [saved]: { status: 302, headers: { location: 'https://wd5.myworkdaysite.com/recruiting/wdco/site/jobs' } },
      'https://wd5.myworkdaysite.com/recruiting/wdco/site/jobs': { body: '<html></html>', headers: { 'content-type': 'text/html' } },
    }).http);
    const r = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/detect`);
    expect(r.status).toBe(200);
    expect(r.body.sources).toEqual([{ type: 'workday', url: saved }]);
    expect((await query('select url from company_sources where company_id = $1', [c.body.id])).rows).toEqual([{ url: saved }]);
  });

  it('finds jobs when only the individual job pages carry structured data (listing page has none)', async () => {
    const c = await newCompany(`Admin Listing ${stamp}`, { website: 'https://listing.example/', careers_url: 'https://listing.example/jobs' });
    const html = { 'content-type': 'text/html' };
    const posting = (t: string) => `<html><script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: t, identifier: t, description: '<p>Build things</p>', jobLocation: { address: { addressLocality: 'Colombo' } } })}</script></html>`;
    setAdminHttp(() => fakeHttp({
      'https://listing.example/jobs': { body: '<html><a href="/jobs/1-dev">Dev</a><a href="/jobs/2-qa">QA</a><a href="/about">About</a></html>', headers: html },
      'https://listing.example/jobs/1-dev': { body: posting('Developer'), headers: html },
      'https://listing.example/jobs/2-qa': { body: posting('QA Engineer'), headers: html },
    }).http);
    const r = await admin.agent.post(`/api/v1/admin/companies/${c.body.id}/detect`);
    expect(r.status).toBe(200);
    expect(r.body.sources).toEqual([{ type: 'jsonld', url: 'https://listing.example/jobs' }]);
    const src = (await admin.agent.get('/api/v1/admin/sources')).body.items.find((x: any) => x.company_id === c.body.id);
    await admin.agent.post(`/api/v1/admin/sources/${src.id}/run`);
    expect((await request(app).get(`/api/v1/companies/${c.body.slug}`)).body.jobs.map((j: any) => j.title).sort()).toEqual(['Developer', 'QA Engineer']);
  });
});

describe('sessions', () => {
  const token = (id: number, iat: number) => `isearch_token=${jwt.sign({ sub: String(id), iat }, config.JWT_SECRET)}`;
  const now = () => Math.floor(Date.now() / 1000);

  it('stops working after a password reset, on every other device', async () => {
    const u = await login('sess1');
    const old = token(u.id, now() - 100);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', old)).status).toBe(200);
    const raw = 'r'.repeat(40);
    await query(`insert into password_resets (user_id, token_hash, expires_at) values ($1,$2, now() + interval '1 hour')`, [u.id, createHash('sha256').update(raw).digest('hex')]);
    const reset = await request(app).post('/api/v1/auth/reset').send({ token: raw, password: 'brandnewpass1' });
    expect(reset.status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', old)).status).toBe(401); // the stolen or forgotten session is dead
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', reset.headers['set-cookie'])).status).toBe(200); // the one that reset is not
  });

  it('stops working once the account is deleted', async () => {
    const u = await login('sess2');
    expect((await u.agent.get('/api/v1/auth/me')).status).toBe(200);
    await query('delete from users where id = $1', [u.id]);
    expect((await u.agent.get('/api/v1/auth/me')).status).toBe(401);
  });

  it('rejects forged and expired tokens', async () => {
    const u = await login('sess3');
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', `isearch_token=${jwt.sign({ sub: String(u.id) }, 'wrong-secret-wrong-secret')}`)).status).toBe(401);
    const expired = jwt.sign({ sub: String(u.id), iat: now() - 1000, exp: now() - 10 }, config.JWT_SECRET);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', `isearch_token=${expired}`)).status).toBe(401);
  });
});

describe('hardening', () => {
  it('answers broken JSON with 400 and oversized bodies with 413, not 500', async () => {
    const bad = await request(app).post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/JSON/);
    const big = await request(app).post('/api/v1/auth/login').send({ email: 'a@b.co', password: 'x'.repeat(150_000) });
    expect(big.status).toBe(413);
  });

  it('rate limits a client that sends too many requests', async () => {
    const small = createApp({ ratePerMin: 5 });
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await request(small).get('/api/v1/health')).status);
    expect(codes.slice(0, 5).every((c) => c === 200)).toBe(true);
    expect(codes.slice(5)).toEqual([429, 429]);
  });

  it('cannot be tricked into a fresh rate limit by a forged X-Forwarded-For when no proxy is trusted', async () => {
    const direct = createApp({ ratePerMin: 2, trustProxy: 0 });
    const codes: number[] = [];
    for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) codes.push((await request(direct).get('/api/v1/health').set('X-Forwarded-For', ip)).status);
    expect(codes).toEqual([200, 200, 429]);
  });

  it('counts each real client separately behind a trusted proxy', async () => {
    const proxied = createApp({ ratePerMin: 2, trustProxy: 1 });
    const hit = async (ip: string) => (await request(proxied).get('/api/v1/health').set('X-Forwarded-For', ip)).status;
    expect([await hit('1.1.1.1'), await hit('1.1.1.1'), await hit('1.1.1.1')]).toEqual([200, 200, 429]);
    expect(await hit('2.2.2.2')).toBe(200); // a different client is not punished for the first one
  });

  it('sends security headers and does not advertise the framework', async () => {
    const r = await request(app).get('/api/v1/health');
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toBeDefined();
  });

  it('refuses to start in production with a weak secret, plain http, or console mail', async () => {
    const saved = { ...process.env };
    try {
      vi.resetModules();
      Object.assign(process.env, { NODE_ENV: 'production', JWT_SECRET: 'change-me-to-a-long-random-string', WEB_ORIGIN: 'http://example.com', SMTP_HOST: 'log' });
      await expect(import('../src/config.js')).rejects.toThrow(/JWT_SECRET[\s\S]*WEB_ORIGIN[\s\S]*SMTP_HOST/);
      Object.assign(process.env, { JWT_SECRET: 'x7Qm2pLw9vKd4RtYb8NcHs3JfGz6AeUo', WEB_ORIGIN: 'https://example.com', SMTP_HOST: 'smtp.example.com' });
      vi.resetModules();
      await expect(import('../src/config.js')).resolves.toBeDefined();
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
      vi.resetModules();
    }
  });
});
