import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { query } from './db.js';
import { authRouter } from './routes/auth.js';
import { profileRouter } from './routes/profile.js';
import { directoryRouter } from './routes/directory.js';
import { notificationsRouter, recommendedRouter } from './routes/notifications.js';
import { applicationsRouter } from './routes/applications.js';
import { csrfGuard } from './middleware/security.js';

export function createApp() {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: config.WEB_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use('/api/v1', csrfGuard);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/profile', profileRouter);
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
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err);
    res.status(500).json({ error: 'Internal server error' });
  });
  return app;
}
