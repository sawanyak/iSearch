import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAdmin, requireAuth } from '../middleware/security.js';
import { detectCompany } from '../ingest/detect.js';
import { PoliteHttp } from '../ingest/http.js';
import { ingestSource } from '../ingest/runner.js';
import type { Source } from '../ingest/types.js';
import { processNewJobs } from '../notify/pipeline.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

// Tests swap in an offline fetcher; the real one obeys robots.txt and rate limits per host.
let makeHttp = () => new PoliteHttp();
export const setAdminHttp = (f: (() => PoliteHttp) | null) => { makeHttp = f ?? (() => new PoliteHttp()); };

// Crawling is slow and hits other people's servers: cap how often one admin can trigger it.
const crawlLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, keyGenerator: (req) => String(req.userId) });

const SOURCE_TYPES = ['greenhouse', 'lever', 'workable', 'jsonld', 'mihcm', 'rootcode', 'workday', 'smartrecruiters', 'custom'] as const;
const httpUrl = z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), 'Must be an http(s) link');
const idOf = (v: string | string[]) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; };
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const nullable = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === '' ? null : v));

// ---- Overview ----
adminRouter.get('/stats', async (_req, res) => {
  const r = await query(`select
    (select count(*)::int from users) as users,
    (select count(*)::int from companies where active) as companies,
    (select count(*)::int from companies where active and verified) as verified_companies,
    (select count(*)::int from companies c where active and exists (select 1 from company_sources s where s.company_id = c.id and s.enabled)) as companies_with_sources,
    (select count(*)::int from jobs where status = 'active') as active_jobs,
    (select count(*)::int from jobs where status = 'active' and title like '[DEMO]%') as demo_jobs,
    (select count(*)::int from company_sources) as sources,
    (select count(*)::int from company_sources where not enabled) as disabled_sources,
    (select count(*)::int from company_sources where enabled and last_status is not null and last_status not like 'ok%') as failing_sources,
    (select max(started_at) from ingestion_runs) as last_run_at`);
  res.json(r.rows[0]);
});

// ---- Companies ----
const companyQ = z.object({
  q: z.string().trim().max(100).optional(),
  filter: z.enum(['no_source', 'unverified', 'inactive']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

adminRouter.get('/companies', async (req, res) => {
  const p = companyQ.safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Invalid query' });
  const { q, filter, page, limit } = p.data;
  const params: unknown[] = [];
  const where: string[] = [filter === 'inactive' ? 'not c.active' : 'true'];
  if (q) { params.push(q); where.push(`c.name ilike '%' || $${params.length} || '%'`); }
  if (filter === 'no_source') where.push('not exists (select 1 from company_sources s where s.company_id = c.id) and c.active');
  if (filter === 'unverified') where.push('not c.verified and c.active');
  const total = await query(`select count(*)::int as n from companies c where ${where.join(' and ')}`, params);
  params.push(limit, (page - 1) * limit);
  const { rows } = await query(
    `select c.id, c.name, c.slug, c.website, c.careers_url, c.headquarters, c.description, c.verified, c.active, c.source, c.review_note,
       (select count(*)::int from company_sources s where s.company_id = c.id) as sources,
       (select count(*)::int from jobs j where j.company_id = c.id and j.status = 'active') as active_jobs
     from companies c where ${where.join(' and ')} order by c.name limit $${params.length - 1} offset $${params.length}`, params);
  res.json({ items: rows, total: total.rows[0].n, page, limit });
});

const companyCreate = z.object({ name: z.string().trim().min(1, 'Name is required').max(160), website: httpUrl.nullish(), careers_url: httpUrl.nullish(), headquarters: nullable(100) });
const companyPatch = z.object({
  name: z.string().trim().min(1).max(160).optional(), website: httpUrl.nullable().optional(), careers_url: httpUrl.nullable().optional(),
  headquarters: nullable(100), description: nullable(5000), review_note: nullable(1000), verified: z.boolean().optional(), active: z.boolean().optional(),
}).refine((o) => Object.keys(o).length > 0, 'Nothing to update');

adminRouter.post('/companies', async (req, res) => {
  const p = companyCreate.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message, field: p.error.issues[0].path[0] });
  const base = slugify(p.data.name) || 'company';
  for (let n = 1; n <= 20; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    const r = await query<{ id: number }>(
      `insert into companies (name, slug, website, careers_url, headquarters, source) values ($1,$2,$3,$4,$5,'admin')
       on conflict (slug) do nothing returning id`, [p.data.name, slug, p.data.website ?? null, p.data.careers_url ?? null, p.data.headquarters ?? null]);
    if (r.rows[0]) return res.status(201).json({ id: r.rows[0].id, slug });
  }
  res.status(409).json({ error: 'Could not find a free slug for that name' });
});

adminRouter.patch('/companies/:id', async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const p = companyPatch.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message, field: p.error.issues[0].path[0] });
  const sets: string[] = [];
  const params: unknown[] = [id];
  for (const [k, v] of Object.entries(p.data)) { if (v === undefined) continue; params.push(v); sets.push(`${k} = $${params.length}`); } // keys come from the schema above, never from the request
  const r = await query(`update companies set ${sets.join(', ')} where id = $1 returning id`, params);
  if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

// Look for job sources on the company's own site (robots.txt obeyed). Whatever it finds is added as an enabled
// source, and a careers page it finds is recorded; an admin can disable or delete anything that looks wrong.
adminRouter.post('/companies/:id/detect', crawlLimiter, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const c = await query('select id, name, website, careers_url from companies where id = $1', [id]);
  if (!c.rows[0]) return res.status(404).json({ error: 'Not found' });
  if (!c.rows[0].website && !c.rows[0].careers_url) return res.status(422).json({ error: 'Add a website or careers link first' });
  res.json(await detectCompany(c.rows[0], makeHttp())); // also records a careers page it finds, if the company had none
});

// ---- Sources ----
const sourceCreate = z.object({ type: z.enum(SOURCE_TYPES), url: httpUrl });

adminRouter.post('/companies/:id/sources', async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const p = sourceCreate.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message, field: p.error.issues[0].path[0] });
  if (!(await query('select 1 from companies where id = $1', [id])).rowCount) return res.status(404).json({ error: 'Company not found' });
  const r = await query<{ id: number }>(
    'insert into company_sources (company_id, type, url) values ($1,$2,$3) on conflict do nothing returning id', [id, p.data.type, p.data.url]);
  if (!r.rows[0]) return res.status(409).json({ error: 'That source is already added' });
  res.status(201).json({ id: r.rows[0].id });
});

adminRouter.get('/sources', async (req, res) => {
  const p = z.object({ problems: z.enum(['1']).optional() }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Invalid query' });
  const { rows } = await query(
    `select s.id, s.company_id, c.name as company_name, c.slug as company_slug, s.type, s.url, s.enabled, s.robots_allowed, s.last_checked_at, s.last_status,
       (select count(*)::int from jobs j where j.source_id = s.id and j.status = 'active') as active_jobs
     from company_sources s join companies c on c.id = s.company_id
     ${p.data.problems ? `where not s.enabled or (s.last_status is not null and s.last_status not like 'ok%')` : ''}
     order by (s.last_status is not null and s.last_status not like 'ok%') desc, c.name, s.id limit 500`);
  res.json({ items: rows });
});

adminRouter.patch('/sources/:id', async (req, res) => {
  const id = idOf(req.params.id);
  const p = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!id || !p.success) return res.status(400).json({ error: 'Invalid request' });
  // Turning a source back on clears a robots.txt block: the admin has decided to try again, and a real block will re-disable it.
  const r = await query('update company_sources set enabled = $2, robots_allowed = case when $2 then null else robots_allowed end where id = $1 returning id', [id, p.data.enabled]);
  if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
});

adminRouter.delete('/sources/:id', async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  // With the source gone nothing would ever refresh or expire its jobs, so close them now instead of leaving them listed forever.
  await query(`update jobs set status = 'expired' where source_id = $1 and status = 'active'`, [id]);
  const r = await query('delete from company_sources where id = $1', [id]);
  if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

const running = new Set<number>();

adminRouter.post('/sources/:id/run', crawlLimiter, async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const s = await query<Source & { enabled: boolean; company_active: boolean }>(
    `select s.id, s.company_id, s.type, s.url, s.enabled, c.active as company_active from company_sources s join companies c on c.id = s.company_id where s.id = $1`, [id]);
  if (!s.rows[0]) return res.status(404).json({ error: 'Not found' });
  if (!s.rows[0].enabled) return res.status(409).json({ error: 'Enable this source first' });
  if (!s.rows[0].company_active) return res.status(409).json({ error: 'This company is hidden' });
  if (running.has(id)) return res.status(409).json({ error: 'This source is already being fetched' });
  running.add(id);
  try {
    const r = await ingestSource(s.rows[0], makeHttp());
    const n = await processNewJobs(r.newJobIds);
    res.json({ ...r, notifications: n });
  } finally { running.delete(id); }
});

adminRouter.get('/sources/:id/runs', async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const { rows } = await query(
    'select id, started_at, finished_at, found, new_jobs, updated, expired, error from ingestion_runs where source_id = $1 order by started_at desc, id desc limit 20', [id]);
  res.json({ items: rows });
});
