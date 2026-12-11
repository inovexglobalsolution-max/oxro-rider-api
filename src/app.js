import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { ZodError } from 'zod';
import { env } from './config/env.js';
import { api } from './routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: env.allowedOrigins.includes('*') ? '*' : env.allowedOrigins }));
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', api);

  app.use((error, _req, res, _next) => {
    if (error instanceof ZodError) {
      return res.status(400).json({
        error: error.issues.map((issue) => issue.message).join('; '),
      });
    }
    const status = Number(error.status) || 500;
    if (status >= 500) console.error('[error]', error);
    return res.status(status).json({ error: error.message || 'Internal server error' });
  });

  return app;
}
