import type { NextFunction, Request, Response } from 'express';
import { COOKIE, readSession } from '../auth.js';
import { config } from '../config.js';

declare module 'express-serve-static-core' {
  interface Request { userId?: number }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const id = readSession(req.cookies?.[COOKIE]);
  if (!id) return res.status(401).json({ error: 'Not signed in' });
  req.userId = id;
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
