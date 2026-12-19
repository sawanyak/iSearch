import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool, query } from '../src/db.js';
import { ingestSource } from '../src/ingest/runner.js';
import type { Source } from '../src/ingest/types.js';
import { fakeHttp } from './helpers.js';

const stamp = Date.now();
let companyId = 0;
const createdSources: number[] = [];

const GH = (token: string) => `https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`;
const gh = (...jobs: { id: number; title: string; loc?: string }[]) => ({
  body: JSON.stringify({ jobs: jobs.map((j) => ({ id: j.id, title: j.title, absolute_url: `https://boards.greenhouse.io/t/jobs/${j.id}`, location: { name: j.loc ?? 'Colombo, Sri Lanka' }, content: '' })) }),
});

async function newSource(type: Source['type'], url: string): Promise<Source> {
  const r = await query<Source>('insert into company_sources (company_id, type, url) values ($1,$2,$3) returning id, company_id, type, url', [companyId, type, url]);
  createdSources.push(r.rows[0].id);
  return r.rows[0];
}
const jobsOf = async (sourceId: number) =>
  (await query<{ external_id: string; status: string; missed_runs: number; title: string }>('select external_id, status, missed_runs, title from jobs where source_id = $1 order by external_id', [sourceId])).rows;

beforeAll(async () => {
  const c = await query<{ id: number }>(`insert into companies (name, slug, website) values ('Runner Test Co', $1, 'https://r.example') returning id`, [`runner-test-${stamp}`]);
  companyId = c.rows[0].id;
});
afterAll(async () => { await query('delete from companies where id = $1', [companyId]); await pool.end(); });

describe('ingestSource', () => {
  it('adds jobs, classifies them, and skips non-Sri-Lankan and unsafe ones', async () => {
    const s = await newSource('greenhouse', 'https://boards.greenhouse.io/t1');
    const { http } = fakeHttp({ [GH('t1')]: { body: JSON.stringify({ jobs: [
      { id: 1, title: 'Backend Developer Intern', absolute_url: 'https://x.example/1', location: { name: 'Colombo' }, content: '' },
      { id: 2, title: 'Engineer', absolute_url: 'https://x.example/2', location: { name: 'London, UK' }, content: '' },
      { id: 3, title: 'Bad Link', absolute_url: 'javascript:alert(1)', location: { name: 'Colombo' }, content: '' },
    ] }) } });
    const r = await ingestSource(s, http);
    expect(r).toMatchObject({ ok: true, found: 3, added: 1, skipped: 2 });
    const j = await query('select job_type, normalized_role, status from jobs where source_id = $1', [s.id]);
    expect(j.rows).toEqual([{ job_type: 'internship', normalized_role: 'backend developer', status: 'active' }]);
    const run = await query('select new_jobs, finished_at from ingestion_runs where source_id = $1', [s.id]);
    expect(run.rows[0].new_jobs).toBe(1);
    expect(run.rows[0].finished_at).not.toBeNull();
  });

  it('is idempotent and detects updates', async () => {
    const s = await newSource('greenhouse', 'https://boards.greenhouse.io/t2');
    const first = fakeHttp({ [GH('t2')]: gh({ id: 1, title: 'Dev A' }) }).http;
    expect((await ingestSource(s, first)).added).toBe(1);
    expect(await ingestSource(s, first)).toMatchObject({ added: 0, updated: 0 });
    const changed = fakeHttp({ [GH('t2')]: gh({ id: 1, title: 'Dev A (renamed)' }) }).http;
    expect(await ingestSource(s, changed)).toMatchObject({ added: 0, updated: 1 });
    expect((await jobsOf(s.id))[0].title).toBe('Dev A (renamed)');
  });

  it('expires a job only after repeated misses, and revives it if it returns', async () => {
    const s = await newSource('greenhouse', 'https://boards.greenhouse.io/t3');
    const both = fakeHttp({ [GH('t3')]: gh({ id: 1, title: 'Keep' }, { id: 2, title: 'Goes away' }) }).http;
    const one = fakeHttp({ [GH('t3')]: gh({ id: 1, title: 'Keep' }) }).http;
    await ingestSource(s, both);
    await ingestSource(s, one);
    expect((await jobsOf(s.id)).find((j) => j.external_id === '2')).toMatchObject({ status: 'active', missed_runs: 1 });
    const r = await ingestSource(s, one);
    expect(r.expired).toBe(1);
    expect((await jobsOf(s.id)).find((j) => j.external_id === '2')).toMatchObject({ status: 'expired' });
    await ingestSource(s, both);
    expect((await jobsOf(s.id)).find((j) => j.external_id === '2')).toMatchObject({ status: 'active', missed_runs: 0 });
  });

  it('never expires anything when the fetch fails', async () => {
    const s = await newSource('greenhouse', 'https://boards.greenhouse.io/t4');
    await ingestSource(s, fakeHttp({ [GH('t4')]: gh({ id: 1, title: 'A' }, { id: 2, title: 'B' }, { id: 3, title: 'C' }) }).http);
    for (let i = 0; i < 3; i++) {
      const r = await ingestSource(s, fakeHttp({ [GH('t4')]: { status: 500 } }).http);
      expect(r.ok).toBe(false);
    }
    expect((await jobsOf(s.id)).every((j) => j.status === 'active' && j.missed_runs === 0)).toBe(true);
    const src = await query('select last_status from company_sources where id = $1', [s.id]);
    expect(src.rows[0].last_status).toMatch(/^error/);
  });

  it('does not wipe a source that suddenly returns nothing', async () => {
    const s = await newSource('greenhouse', 'https://boards.greenhouse.io/t5');
    await ingestSource(s, fakeHttp({ [GH('t5')]: gh({ id: 1, title: 'Role E' }, { id: 2, title: 'Role F' }, { id: 3, title: 'Role G' }) }).http);
    expect((await jobsOf(s.id)).length).toBe(3); // precondition: the jobs really exist
    const empty = fakeHttp({ [GH('t5')]: gh() }).http;
    for (let i = 0; i < 3; i++) expect((await ingestSource(s, empty)).error).toMatch(/Suspicious/);
    expect((await jobsOf(s.id)).every((j) => j.status === 'active')).toBe(true);
  });

  it('expires jobs whose deadline has passed', async () => {
    const s = await newSource('jsonld', 'https://r.example/careers');
    const page = (valid: string) => ({ body: `<script type="application/ld+json">{"@type":"JobPosting","title":"Dev","url":"https://r.example/j/1","identifier":"J1","validThrough":"${valid}","jobLocation":{"address":{"addressLocality":"Colombo"}}}</script>` });
    await ingestSource(s, fakeHttp({ 'https://r.example/careers': page('2099-01-01') }).http);
    expect((await jobsOf(s.id))[0].status).toBe('active');
    const r = await ingestSource(s, fakeHttp({ 'https://r.example/careers': page('2020-01-01') }).http);
    expect(r.expired).toBe(1);
  });

  it('does not list the same posting twice when two sources carry it', async () => {
    const a = await newSource('greenhouse', 'https://boards.greenhouse.io/t7a');
    const b = await newSource('greenhouse', 'https://boards.greenhouse.io/t7b');
    await ingestSource(a, fakeHttp({ [GH('t7a')]: gh({ id: 1, title: 'Same Role' }) }).http);
    const r = await ingestSource(b, fakeHttp({ [GH('t7b')]: gh({ id: 9, title: 'same role' }) }).http);
    expect(r).toMatchObject({ added: 0, skipped: 1 });
  });

  it('disables a careers-page source that robots.txt forbids, without fetching the page', async () => {
    const s = await newSource('jsonld', 'https://blocked.example/careers');
    const { http, calls } = fakeHttp({ 'https://blocked.example/robots.txt': { body: 'User-agent: *\nDisallow: /' }, 'https://blocked.example/careers': { body: 'x' } });
    const r = await ingestSource(s, http);
    expect(r.ok).toBe(false);
    expect(calls).not.toContain('https://blocked.example/careers');
    const row = await query('select enabled, robots_allowed from company_sources where id = $1', [s.id]);
    expect(row.rows[0]).toEqual({ enabled: false, robots_allowed: false });
  });

  it('crawls a careers page and its job links, tolerating a blocked or failing link', async () => {
    const s = await newSource('jsonld', 'https://c.example/careers');
    const ld = (n: number) => `<script type="application/ld+json">{"@type":"JobPosting","title":"Job ${n}","url":"https://c.example/jobs/${n}","identifier":"c${n}","jobLocation":{"address":{"addressLocality":"Colombo"}}}</script>`;
    const { http, calls } = fakeHttp({
      'https://c.example/robots.txt': { body: 'User-agent: *\nDisallow: /jobs/3' },
      'https://c.example/careers': { body: '<a href="/jobs/1">1</a><a href="/jobs/2">2</a><a href="/jobs/3">3</a><a href="/about">about</a><a href="https://other.example/jobs/9">ext</a>' },
      'https://c.example/jobs/1': { body: ld(1) },
      'https://c.example/jobs/2': { status: 500 },
      'https://c.example/jobs/3': { body: ld(3) },
    });
    const r = await ingestSource(s, http);
    expect(r).toMatchObject({ ok: true, added: 1 });
    expect(calls).not.toContain('https://c.example/jobs/3');
    expect(calls).not.toContain('https://other.example/jobs/9');
    expect(calls).not.toContain('https://c.example/about');
  });
});
