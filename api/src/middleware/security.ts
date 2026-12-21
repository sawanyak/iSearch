import type { NextFunction, Request, Response } from 'express';
import { clearSession, COOKIE, readSession } from '../auth.js';
import { config } from '../config.js';
import { query } from '../db.js';

declare module 'express-serve-static-core' {
  interface Request { userId?: number; isAdmin?: boolean }
}

/**
 * Signed-in people only. Checks the database on every request, so a deleted account, or a token issued before the
 * last password change, stops working immediately instead of lingering for the token's 7 days.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const s = readSession(req.cookies?.[COOKIE]);
  if (!s) return res.status(401).json({ error: 'Not signed in' });
  const { rows } = await query<{ is_admin: boolean; changed: number | null }>(
    'select is_admin, extract(epoch from password_changed_at)::float8 as changed from users where id = $1', [s.id]);
  const u = rows[0];
  if (!u || (u.changed !== null && s.iat < Math.floor(u.changed))) {
    clearSession(res);
    return res.status(401).json({ error: 'Not signed in' });
  }
  req.userId = s.id;
  req.isAdmin = u.is_admin;
  next();
}

/** Use after requireAuth. Admin status is read from the database each time, never from the token. */
export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.isAdmin) return res.status(403).json({ error: 'Admins only' });
  next();
}

// CSRF defence for cookie auth: cookies are SameSite=Lax, and state-changing requests must
// come from the configured web origin (when the browser sends Origin) and be JSON.
export function csrfGuard(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && origin !== config.WEB_ORIGIN) return res.status(403).json({ error: 'Bad origin' });
  // Only requests that carry a body need to be JSON. Bodiless ones (a DELETE, a POST with nothing to say) have no
  // Content-Length header or a zero one.
  const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
  if (hasBody && !req.is('application/json')) return res.status(415).json({ error: 'JSON required' });
  next();
}
