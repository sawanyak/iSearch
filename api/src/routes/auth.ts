import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { query } from '../db.js';
import { clearSession, hashPassword, setSession, verifyPassword } from '../auth.js';
import { createHash, randomBytes } from 'node:crypto';
import { requireAuth } from '../middleware/security.js';
import { sendMail } from '../notify/mail.js';
import { resetEmail } from '../notify/templates.js';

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
  const prof = await query('select (full_name is not null and cardinality(roles) > 0) as onboarded from profiles where user_id = $1', [req.userId]);
  res.json({ ...rows[0], onboarded: !!prof.rows[0]?.onboarded });
});

// ---- Password reset ----
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
const forgotLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });

authRouter.post('/forgot', forgotLimiter, async (req, res) => {
  const p = z.object({ email: z.string().trim().toLowerCase().email().max(254) }).safeParse(req.body);
  // Same answer whether or not the account exists, so this can't be used to discover who has an account.
  res.json({ ok: true });
  if (!p.success) return;
  try {
    const u = await query<{ id: number }>('select id from users where email = $1', [p.data.email]);
    if (!u.rows[0]) return;
    const token = randomBytes(32).toString('hex');
    await query('delete from password_resets where user_id = $1 and used_at is null', [u.rows[0].id]);
    await query(`insert into password_resets (user_id, token_hash, expires_at) values ($1,$2, now() + interval '1 hour')`, [u.rows[0].id, sha(token)]);
    await sendMail(resetEmail(p.data.email, token));
  } catch (e: any) {
    console.error('password reset email failed:', e?.message ?? e);
  }
});

authRouter.post('/reset', limiter, async (req, res) => {
  const p = z.object({ token: z.string().min(20).max(200), password: creds.shape.password }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message });
  const t = await query<{ id: number; user_id: number }>(
    'select id, user_id from password_resets where token_hash = $1 and used_at is null and expires_at > now()', [sha(p.data.token)]);
  if (!t.rows[0]) return res.status(400).json({ error: 'This reset link is invalid or has expired. Request a new one.' });
  // Node's clock, not the database's: the new session token below is stamped with Node's clock, and the two are compared.
  await query('update users set password_hash = $2, password_changed_at = $3 where id = $1', [t.rows[0].user_id, await hashPassword(p.data.password), new Date()]);
  await query('delete from password_resets where user_id = $1', [t.rows[0].user_id]);
  setSession(res, t.rows[0].user_id);
  res.json({ ok: true });
});
