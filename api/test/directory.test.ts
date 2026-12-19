import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { pool, query } from '../src/db.js';

const app = createApp();
const slug = `zz-test-co-${Date.now()}`;
let companyId = 0;
let inactiveId = 0;

beforeAll(async () => {
  const c = await query<{ id: number }>(
    `insert into companies (name, slug, website, headquarters, active) values ('ZZ Test Co', $1, 'https://zz.example', 'Colombo', true) returning id`, [slug]);
  companyId = c.rows[0].id;
  const off = await query<{ id: number }>(
    `insert into companies (name, slug, headquarters, active) values ('ZZ Hidden Co', $1, 'Colombo', false) returning id`, [`${slug}-off`]);
  inactiveId = off.rows[0].id;
  const ins = (cid: number, ext: string, title: string, o: Record<string, any> = {}) =>
    query(`insert into jobs (company_id, external_id, title, description, location, work_mode, job_type, skills, apply_url, status, valid_through)
           values ($1,$2,$3,$4,$5,$6,$7,$8,'https://zz.example/apply',$9,$10)`,
      [cid, ext, title, o.desc ?? 'Build things', o.loc ?? 'Colombo', o.mode ?? 'hybrid', o.type ?? 'internship',
       o.skills ?? [], o.status ?? 'active', o.valid ?? null]);
  await ins(companyId, 'a', 'Zebra Backend Intern', { skills: ['node.js'] });
  await ins(companyId, 'b', 'Zebra QA Graduate', { type: 'graduate', mode: 'onsite', loc: 'Kandy' });
  await ins(companyId, 'c', 'Zebra Expired Role', { status: 'expired' });
  await ins(companyId, 'd', 'Zebra Past Deadline', { valid: new Date(Date.now() - 86400000) });
  await ins(inactiveId, 'e', 'Zebra Hidden Company Job');
});

afterAll(async () => {
  await query('delete from companies where id = any($1)', [[companyId, inactiveId]]);
  await pool.end();
});

describe('companies', () => {
  it('searches by name and counts only active jobs', async () => {
    const r = await request(app).get('/api/v1/companies').query({ q: 'ZZ Test' });
    expect(r.status).toBe(200);
    const co = r.body.items.find((c: any) => c.slug === slug);
    expect(co.open_jobs).toBe(2); // a and b only: c is expired, d is past its deadline
  });

  it('hides inactive companies', async () => {
    const r = await request(app).get('/api/v1/companies').query({ q: 'ZZ Hidden' });
    expect(r.body.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/companies/${slug}-off`)).status).toBe(404);
  });

  it('returns details with active jobs, 404 for unknown', async () => {
    const r = await request(app).get(`/api/v1/companies/${slug}`);
    expect(r.status).toBe(200);
    expect(r.body.jobs.map((j: any) => j.title)).not.toContain('Zebra Expired Role');
    expect((await request(app).get('/api/v1/companies/nope-nope')).status).toBe(404);
  });

  it('filters to hiring companies only', async () => {
    const r = await request(app).get('/api/v1/companies').query({ hiring: '1', limit: 50 });
    expect(r.body.items.every((c: any) => c.open_jobs > 0)).toBe(true);
  });
});

describe('jobs', () => {
  const find = (q: Record<string, string>) => request(app).get('/api/v1/jobs').query({ company: slug, ...q });

  it('excludes expired, past-deadline and inactive-company jobs', async () => {
    const titles = (await find({})).body.items.map((j: any) => j.title);
    expect(titles.sort()).toEqual(['Zebra Backend Intern', 'Zebra QA Graduate']);
    const hidden = await request(app).get('/api/v1/jobs').query({ q: 'Hidden Company' });
    expect(hidden.body.items).toHaveLength(0);
  });

  it('applies text, skill and filter queries', async () => {
    expect((await find({ q: 'backend' })).body.total).toBe(1);
    expect((await find({ q: 'Node.js' })).body.total).toBe(1);
    expect((await find({ job_type: 'graduate' })).body.items[0].title).toBe('Zebra QA Graduate');
    expect((await find({ work_mode: 'onsite' })).body.total).toBe(1);
    expect((await find({ location: 'kand' })).body.total).toBe(1);
  });

  it('is safe against SQL injection and rejects bad filters', async () => {
    expect((await find({ q: "'; drop table jobs; --" })).status).toBe(200);
    expect((await find({ work_mode: 'moon' })).status).toBe(400);
    expect((await request(app).get('/api/v1/jobs').query({ limit: '9999' })).status).toBe(400);
  });

  it('paginates', async () => {
    const r = await find({ limit: '1', page: '2' });
    expect(r.body.items).toHaveLength(1);
    expect(r.body.total).toBe(2);
  });

  it('gets one job, 400/404 for bad ids', async () => {
    const id = (await find({})).body.items[0].id;
    const r = await request(app).get(`/api/v1/jobs/${id}`);
    expect(r.status).toBe(200);
    expect(r.body.company_name).toBe('ZZ Test Co');
    expect(r.body).not.toHaveProperty('search_vector');
    expect((await request(app).get('/api/v1/jobs/abc')).status).toBe(400);
    expect((await request(app).get('/api/v1/jobs/999999999')).status).toBe(404);
  });
});
