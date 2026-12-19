import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { clearSession, hashPassword, setSession, verifyPassword } from '../auth.js';
import { requireAuth } from '../middleware/security.js';

export const authRouter = Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
const creds = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
});

authRouter.post('/register', limiter, async (req, res) => {
  const p = creds.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message });
  const hash = await hashPassword(p.data.password);
  try {
    const { rows } = await query<{ id: number }>(
      'insert into users (email, password_hash) values ($1,$2) returning id', [p.data.email, hash]);
    await query('insert into profiles (user_id) values ($1)', [rows[0].id]);
    setSession(res, rows[0].id);
    res.status(201).json({ id: rows[0].id, email: p.data.email });
  } catch (e: any) {
    if (e.code === '23505') return res.status(409).json({ error: 'An account with this email already exists' });
    throw e;
  }
});

authRouter.post('/login', limiter, async (req, res) => {
  const p = creds.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Invalid email or password' });
  const { rows } = await query<{ id: number; password_hash: string }>(
    'select id, password_hash from users where email = $1', [p.data.email]);
  const ok = rows[0] && (await verifyPassword(rows[0].password_hash, p.data.password));
  if (!ok) return res.status(401).json({ error: 'Invalid email or password' });
  setSession(res, rows[0].id);
  res.json({ id: rows[0].id, email: p.data.email });
});

authRouter.post('/logout', (_req, res) => { clearSession(res); res.status(204).end(); });

authRouter.get('/me', requireAuth, async (req, res) => {
  const { rows } = await query('select id, email, is_admin from users where id = $1', [req.userId]);
  if (!rows[0]) { clearSession(res); return res.status(401).json({ error: 'Not signed in' }); }
  const prof = await query('select (full_name is not null and cardinality(roles) > 0) as onboarded from profiles where user_id = $1', [req.userId]);
  res.json({ ...rows[0], onboarded: !!prof.rows[0]?.onboarded });
});
