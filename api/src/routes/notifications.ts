import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/security.js';
import { readUnsubToken } from '../notify/templates.js';
import { scoreJob } from '../notify/matching.js';

export const notificationsRouter = Router();

// One-click unsubscribe from the link in every alert email. Public on purpose: the signed token is the credential.
notificationsRouter.post('/unsubscribe', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 }), async (req, res) => {
  const p = z.object({ token: z.string().min(10).max(2000) }).safeParse(req.body);
  const userId = p.success ? readUnsubToken(p.data.token) : null;
  if (!userId) return res.status(400).json({ error: 'This unsubscribe link is invalid or has expired' });
  await query('update profiles set notify_email = false where user_id = $1', [userId]);
  await query(`update notifications set email_status = 'none' where user_id = $1 and email_status = 'pending'`, [userId]);
  res.json({ ok: true });
});

notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req, res) => {
  const p = z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), unread: z.enum(['1']).optional() }).safeParse(req.query);
  if (!p.success) return res.status(400).json({ error: 'Invalid query' });
  const { rows } = await query(
    `select n.id, n.score, n.reasons, n.read_at, n.created_at, j.id as job_id, j.title, j.location, j.work_mode, j.job_type,
            (j.status = 'active') as job_active, c.name as company_name, c.slug as company_slug
     from notifications n join jobs j on j.id = n.job_id join companies c on c.id = j.company_id
     where n.user_id = $1 and n.in_app ${p.data.unread ? 'and n.read_at is null' : ''}
     order by n.created_at desc, n.id desc limit $2`, [req.userId, p.data.limit]);
  const unread = await query('select count(*)::int as n from notifications where user_id = $1 and in_app and read_at is null', [req.userId]);
  res.json({ items: rows, unread: unread.rows[0].n });
});

notificationsRouter.get('/unread-count', async (req, res) => {
  const r = await query('select count(*)::int as n from notifications where user_id = $1 and in_app and read_at is null', [req.userId]);
  res.json({ unread: r.rows[0].n });
});

notificationsRouter.post('/read-all', async (req, res) => {
  await query('update notifications set read_at = now() where user_id = $1 and read_at is null', [req.userId]);
  res.status(204).end();
});

notificationsRouter.post('/:id/read', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid id' });
  const r = await query('update notifications set read_at = coalesce(read_at, now()) where id = $1 and user_id = $2', [id, req.userId]);
  if (!r.rowCount) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

// ---- Personalised job feed ----
export const recommendedRouter = Router();
recommendedRouter.use(requireAuth);

recommendedRouter.get('/', async (req, res) => {
  const prof = await query(
    `select roles, skills, locations, work_modes, job_types, experience_level, match_threshold from profiles where user_id = $1`, [req.userId]);
  const p = prof.rows[0];
  if (!p || !p.roles.length) return res.json({ items: [], needsProfile: true });
  const jobs = await query(
    `select j.id, j.title, j.normalized_role, j.skills, j.location, j.work_mode, j.job_type, j.level, j.apply_url, j.posted_at,
            j.first_seen_at, j.last_seen_at, c.id as company_id, c.name as company_name, c.slug as company_slug
     from jobs j join companies c on c.id = j.company_id
     where j.status = 'active' and c.active and (j.valid_through is null or j.valid_through > now())
     order by j.posted_at desc nulls last, j.first_seen_at desc limit 500`);
  const scored = jobs.rows.map((j) => ({ ...scoreJob(p, j), j })).sort((a, b) => b.score - a.score);
  const strong = scored.filter((x) => x.score >= p.match_threshold);
  // Never show an empty feed when there are decent partial matches.
  const picked = (strong.length >= 5 ? strong : [...strong, ...scored.filter((x) => x.score >= 40 && x.score < p.match_threshold)]).slice(0, 20);
  res.json({ items: picked.map(({ j, score, reasons }) => { const { normalized_role, ...rest } = j; return { ...rest, score, reasons }; }) });
});
