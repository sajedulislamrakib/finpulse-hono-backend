import { serve } from '@hono/node-server';
import app from './app.js';
import { env } from './env.js';
import { initDatabase } from './db/index.js';

await initDatabase();

serve(
  {
    fetch: app.fetch,
    port: env.PORT,
  },
  (info) => {
    console.log(`FinPulse Hono API running at http://localhost:${info.port}`);
  }
);
