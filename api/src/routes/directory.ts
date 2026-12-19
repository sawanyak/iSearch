import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';

export const directoryRouter = Router();

const page = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
const text = z.string().trim().max(100).optional().transform((v) => v || undefined);

// A job is shown only while active and before its deadline (if any).
const LIVE_JOB = `(j.status = 'active' and (j.valid_through is null or j.valid_through > now()))`;

const JOB_SELECT =`select j.id, j.title, j.location, j.work_mode, j.job_type, j.level, j.skills, j.apply_url, j.posted_at,
  j.first_seen_at, j.last_seen_at, c.id as company_id, c.name as company_name, c.slug as company_slug, c.logo_url
  from jobs j join companies c on c.id = j.company_id`;

// ---- Companies ----
const companyQ = page.extend({ q: text, city: text, hiring: z.enum(['1']).optional() });

directoryRouter.get('/companies', async (req, res) => {
  const p = companyQ.safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Invalid query' });
  const { q, city, hiring, page: pg, limit } = p.data;
  const params: unknown[] = [];
  const where = ['c.active'];
  if (q) {
    params.push(q);
    where.push(`(c.name ilike '%' || $${params.length} || '%' or c.name % $${params.length})`);
  }
  if (city) {
    params.push(city);
    where.push(`c.headquarters ilike $${params.length}`);
  }
  const having = hiring ? 'having count(j.id) > 0' : '';
  const base = `from companies c left join jobs j on j.company_id = c.id and ${LIVE_JOB}
                where ${where.join(' and ')} group by c.id ${having}`;
  const total = await query(`select count(*)::int as n from (select c.id ${base}) t`, params);
  params.push(limit, (pg - 1) * limit);
  const { rows } = await query(
    `select c.id, c.name, c.slug, c.website, c.careers_url, c.headquarters, c.industries, c.logo_url, c.verified,
            count(j.id)::int as open_jobs ${base}
     order by count(j.id) desc, c.name asc limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  res.json({ items: rows, total: total.rows[0].n, page: pg, limit });
});

directoryRouter.get('/companies/cities', async (_req, res) => {
  const { rows } = await query(
    `select headquarters as city, count(*)::int as n from companies where active and headquarters is not null
     group by headquarters order by n desc`,
  );
  res.json(rows);
});

directoryRouter.get('/companies/:slug', async (req, res) => {
  const { rows } = await query(
    `select id, name, slug, website, careers_url, description, size, founded_year, headquarters, industries, tech_stack,
            logo_url, verified from companies where slug = $1 and active`,
    [req.params.slug],
  );
  if (!rows[0]) return res.status(404).json({ error: 'Company not found' });
  const jobs = await query(
    `${JOB_SELECT} where j.company_id = $1 and ${LIVE_JOB}
     order by j.posted_at desc nulls last, j.first_seen_at desc`,
    [rows[0].id],
  );
  res.json({ ...rows[0], jobs: jobs.rows });
});

// ---- Jobs ----
const jobQ = page.extend({
  q: text,
  location: text,
  company: text,
  work_mode: z.enum(['onsite', 'hybrid', 'remote']).optional(),
  job_type: z.enum(['internship', 'graduate', 'junior', 'other']).optional(),
});

directoryRouter.get('/jobs', async (req, res) => {
  const p = jobQ.safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Invalid query' });
  const { q, location, company, work_mode, job_type, page: pg, limit } = p.data;
  const params: unknown[] = [];
  const where = [LIVE_JOB, 'c.active'];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.split('$?').join(`$${params.length}`));
  };
  if (q) add(`(j.search_vector @@ websearch_to_tsquery('english', $?) or j.title ilike '%' || $? || '%' or lower($?) = any(j.skills))`, q);
  if (location) add(`j.location ilike '%' || $? || '%'`, location);
  if (company) add(`c.slug = $?`, company);
  if (work_mode) add(`j.work_mode = $?`, work_mode);
  if (job_type) add(`j.job_type = $?`, job_type);
  const w = where.join(' and ');
  const total = await query(`select count(*)::int as n from jobs j join companies c on c.id = j.company_id where ${w}`, params);
  params.push(limit, (pg - 1) * limit);
  const { rows } = await query(
    `${JOB_SELECT} where ${w} order by j.posted_at desc nulls last, j.first_seen_at desc
     limit $${params.length - 1} offset $${params.length}`,
    params,
  );
  res.json({ items: rows, total: total.rows[0].n, page: pg, limit });
});

directoryRouter.get('/jobs/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid id' });
  const { rows } = await query(
    `select j.id, j.title, j.description, j.location, j.work_mode, j.job_type, j.level, j.skills, j.apply_url,
            j.posted_at, j.valid_through, j.first_seen_at, j.last_seen_at, j.status,
            c.id as company_id, c.name as company_name, c.slug as company_slug, c.website as company_website,
            c.headquarters as company_hq
     from jobs j join companies c on c.id = j.company_id where j.id = $1 and c.active`,
    [id],
  );
  if (!rows[0]) return res.status(404).json({ error: 'Job not found' });
  res.json(rows[0]);
});
