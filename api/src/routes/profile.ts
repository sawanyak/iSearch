import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { requireAuth } from '../middleware/security.js';
import { backfillForUser } from '../notify/pipeline.js';

export const profileRouter = Router();
profileRouter.use(requireAuth);

const list = (max = 30) => z.array(z.string().trim().min(1).max(60)).max(max)
  .transform((a) => [...new Set(a.map((s) => s.toLowerCase()))]);

const body = z.object({
  full_name: z.string().trim().min(1).max(120),
  university: z.string().trim().max(160).nullish().transform((v) => v || null),
  graduation_year: z.number().int().min(2000).max(2100).nullish(),
  experience_level: z.enum(['intern', 'graduate', 'junior']),
  roles: list(10).refine((a) => a.length > 0, 'Choose at least one role'),
  skills: list(40),
  locations: list(10),
  work_modes: z.array(z.enum(['onsite', 'hybrid', 'remote'])).max(3),
  job_types: z.array(z.enum(['internship', 'graduate', 'junior'])).max(3),
  notify_in_app: z.boolean(),
  notify_email: z.boolean(),
  digest_frequency: z.enum(['instant', 'daily']),
  match_threshold: z.number().int().min(0).max(100),
});

const COLS = 'full_name, university, graduation_year, experience_level, roles, skills, locations, work_modes, job_types, notify_in_app, notify_email, digest_frequency, match_threshold';

profileRouter.get('/', async (req, res) => {
  const { rows } = await query(`select ${COLS} from profiles where user_id = $1`, [req.userId]);
  res.json(rows[0] ?? null);
});

profileRouter.put('/', async (req, res) => {
  const p = body.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message, field: p.error.issues[0].path[0] });
  const d = p.data;
  const { rows } = await query(
    `update profiles set full_name=$2, university=$3, graduation_year=$4, experience_level=$5, roles=$6, skills=$7,
       locations=$8, work_modes=$9, job_types=$10, notify_in_app=$11, notify_email=$12, digest_frequency=$13,
       match_threshold=$14, updated_at=now()
     where user_id=$1 returning ${COLS}`,
    [req.userId, d.full_name, d.university, d.graduation_year ?? null, d.experience_level, d.roles, d.skills,
     d.locations, d.work_modes, d.job_types, d.notify_in_app, d.notify_email, d.digest_frequency, d.match_threshold]);
  // Show current matches straight away. A failure here must not fail the save.
  await backfillForUser(req.userId!).catch((e) => console.error('backfill failed:', e.message));
  res.json(rows[0]);
});
