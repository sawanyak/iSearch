import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/security.js';

export const applicationsRouter = Router();
applicationsRouter.use(requireAuth);

export const STATUSES = ['saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'] as const;
const status = z.enum(STATUSES);
const url = z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u), 'Must be an http(s) link');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31');
const text = (max: number) => z.string().trim().max(max);

const fromJob = z.object({ job_id: z.number().int().positive(), status: status.default('saved') });
const manual = z.object({
  company_name: text(160).min(1, 'Company is required'),
  job_title: text(200).min(1, 'Job title is required'),
  apply_url: url.nullish(),
  status: status.default('applied'),
  applied_at: day.nullish(),
  notes: text(5000).nullish(),
});
const patch = z
  .object({
    status: status.optional(),
    notes: text(5000).nullable().optional(),
    applied_at: day.nullable().optional(),
    reminder_at: z.string().datetime({ offset: true }).nullable().optional(),
    company_name: text(160).min(1).optional(),
    job_title: text(200).min(1).optional(),
    apply_url: url.nullable().optional(),
  })
  .refine((o) => Object.keys(o).length > 0, 'Nothing to update');

const SELECT = `select a.id, a.job_id, a.company_name, a.job_title, a.apply_url, a.status, a.applied_at::text as applied_at, a.notes,
  a.reminder_at, a.reminder_sent_at, a.created_at, a.updated_at, j.status as job_status, c.slug as company_slug
  from applications a left join jobs j on j.id = a.job_id left join companies c on c.id = j.company_id`;

const idOf = (v: string) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const addEvent = (applicationId: number, s: string) =>
  query('insert into application_events (application_id, status) values ($1,$2)', [applicationId, s]);

applicationsRouter.get('/', async (req, res) => {
  const p = z.object({ status: status.optional() }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Invalid status' });
  const { rows } = await query(
    `${SELECT} where a.user_id = $1 ${p.data.status ? 'and a.status = $2' : ''} order by a.updated_at desc, a.id desc`,
    p.data.status ? [req.userId, p.data.status] : [req.userId],
  );
  res.json({ items: rows });
});

// Which jobs the person already tracks: lets job pages show "Saved" or "Applied" without loading everything.
applicationsRouter.get('/by-job', async (req, res) => {
  const { rows } = await query('select job_id, id, status from applications where user_id = $1 and job_id is not null', [req.userId]);
  res.json({ items: rows });
});

applicationsRouter.post('/', async (req, res) => {
  const job = fromJob.safeParse(req.body);
  if (job.success) {
    const j = await query<{ id: number; title: string; apply_url: string; company_name: string }>(
      `select j.id, j.title, j.apply_url, c.name as company_name from jobs j join companies c on c.id = j.company_id where j.id = $1 and c.active`,
      [job.data.job_id],
    );
    if (!j.rows[0]) return res.status(404).json({ error: 'Job not found' });
    const dup = await query('select id from applications where user_id = $1 and job_id = $2', [req.userId, job.data.job_id]);
    if (dup.rows[0]) return res.status(409).json({ error: 'You are already tracking this job', id: dup.rows[0].id });
    const r = await query<{ id: number }>(
      `insert into applications (user_id, job_id, company_name, job_title, apply_url, status, applied_at)
       values ($1,$2,$3,$4,$5,$6, case when $6 = 'saved' then null else current_date end) returning id`,
      [req.userId, j.rows[0].id, j.rows[0].company_name, j.rows[0].title, j.rows[0].apply_url, job.data.status],
    );
    await addEvent(r.rows[0].id, job.data.status);
    return res.status(201).json((await query(`${SELECT} where a.id = $1`, [r.rows[0].id])).rows[0]);
  }
  const m = manual.safeParse(req.body);
  if (!m.success) return res.status(400).json({ error: m.error.issues[0].message, field: m.error.issues[0].path[0] });
  const d = m.data;
  const r = await query<{ id: number }>(
    `insert into applications (user_id, company_name, job_title, apply_url, status, applied_at, notes)
     values ($1,$2,$3,$4,$5, coalesce($6::date, case when $5 = 'saved' then null else current_date end), $7) returning id`,
    [req.userId, d.company_name, d.job_title, d.apply_url ?? null, d.status, d.applied_at ?? null, d.notes ?? null],
  );
  await addEvent(r.rows[0].id, d.status);
  res.status(201).json((await query(`${SELECT} where a.id = $1`, [r.rows[0].id])).rows[0]);
});

applicationsRouter.get('/:id', async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const a = await query(`${SELECT} where a.id = $1 and a.user_id = $2`, [id, req.userId]);
  if (!a.rows[0]) return res.status(404).json({ error: 'Not found' });
  const events = await query('select status, created_at from application_events where application_id = $1 order by id', [id]);
  res.json({ ...a.rows[0], events: events.rows });
});

applicationsRouter.patch('/:id', async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const p = patch.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message, field: p.error.issues[0].path[0] });
  const cur = await query<{ status: string; applied_at: string | null }>(
    'select status, applied_at::text as applied_at from applications where id = $1 and user_id = $2',
    [id, req.userId],
  );
  if (!cur.rows[0]) return res.status(404).json({ error: 'Not found' });
  const d = p.data;

  const sets: string[] = ['updated_at = now()'];
  const params: unknown[] = [id, req.userId];
  const set = (col: string, v: unknown, cast = '') => {
    params.push(v);
    sets.push(`${col} = $${params.length}${cast}`);
  };
  if (d.status !== undefined) set('status', d.status);
  if (d.notes !== undefined) set('notes', d.notes || null);
  if (d.company_name !== undefined) set('company_name', d.company_name);
  if (d.job_title !== undefined) set('job_title', d.job_title);
  if (d.apply_url !== undefined) set('apply_url', d.apply_url);
  if (d.applied_at !== undefined) set('applied_at', d.applied_at, '::date');
  else if (d.status && d.status !== 'saved' && !cur.rows[0].applied_at) sets.push('applied_at = current_date'); // moving past "saved" means it was applied
  if (d.reminder_at !== undefined) {
    set('reminder_at', d.reminder_at, '::timestamptz');
    sets.push('reminder_sent_at = null');
  }

  await query(`update applications set ${sets.join(', ')} where id = $1 and user_id = $2`, params);
  if (d.status !== undefined && d.status !== cur.rows[0].status) await addEvent(id, d.status);
  res.json((await query(`${SELECT} where a.id = $1`, [id])).rows[0]);
});

applicationsRouter.delete('/:id', async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ error: 'Invalid id' });
  const r = await query('delete from applications where id = $1 and user_id = $2', [id, req.userId]);
  if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});
