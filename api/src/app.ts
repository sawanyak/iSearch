import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { query } from './db.js';
import { authRouter } from './routes/auth.js';
import { profileRouter } from './routes/profile.js';
import { directoryRouter } from './routes/directory.js';
import { notificationsRouter, recommendedRouter } from './routes/notifications.js';
import { adminRouter } from './routes/admin.js';
import { applicationsRouter } from './routes/applications.js';
import { csrfGuard } from './middleware/security.js';

export function createApp(opts: { ratePerMin?: number; log?: boolean; trustProxy?: number } = {}) {
  const app = express();
  const hops = opts.trustProxy ?? config.TRUST_PROXY;
  if (hops > 0) app.set('trust proxy', hops);
  app.use(helmet());
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));

  // One line per request, with the path only: query strings and bodies can hold tokens or personal details.
  if (opts.log ?? config.NODE_ENV !== 'test') {
    app.use((req, res, next) => {
      const t = Date.now();
      res.on('finish', () => console.log(`${req.method} ${req.baseUrl}${req.path} ${res.statusCode} ${Date.now() - t}ms`));
      next();
    });
  }

  // A blanket ceiling per address, on top of the tighter limits on login, reset and crawling.
  app.use('/api/v1', rateLimit({ windowMs: 60 * 1000, limit: opts.ratePerMin ?? config.RATE_LIMIT_PER_MIN, standardHeaders: true, legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: 'Too many requests. Slow down and try again in a minute.' }) }));

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use('/api/v1', csrfGuard);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/profile', profileRouter);
  app.use('/api/v1/admin', adminRouter);
  app.use('/api/v1/applications', applicationsRouter);
  app.use('/api/v1/notifications', notificationsRouter);
  app.use('/api/v1/jobs/recommended', recommendedRouter); // before directoryRouter so ":id" doesn't capture it
  app.use('/api/v1', directoryRouter);

  app.get('/api/v1/health', async (_req, res) => {
    try {
      await query('select 1');
      res.json({ status: 'ok', db: 'up' });
    } catch {
      res.status(503).json({ status: 'degraded', db: 'down' });
    }
  });

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use((err: Error & { status?: number; type?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    // Bad input from the client (broken JSON, oversized body) is a 4xx, not a server fault.
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large' });
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}
