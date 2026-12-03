import { Hono } from 'hono';
import { logger } from 'hono/logger';
import { requestId } from 'hono/request-id';
import { secureHeaders } from 'hono/secure-headers';
import { cors } from 'hono/cors';
import { HTTPException } from 'hono/http-exception';
import { timing } from './middleware/timing.js';
import authRoutes from './routes/auth.js';
import transactionRoutes from './routes/transactions.js';
import streamRoutes from './routes/stream.js';
import webhookRoutes from './routes/webhooks.js';

const app = new Hono();

// 1. Global Middleware Stack (Onion Model)
app.use('*', logger());
app.use('*', timing);
app.use('*', requestId());
app.use('*', secureHeaders());
app.use('/api/*', cors());

// 2. Health Check
app.get('/', (c) => {
  return c.json({
    service: 'FinPulse MFS & Offline Sync API',
    runtime: 'Hono Web Standards',
    status: 'healthy',
    requestId: c.get('requestId'),
  });
});

// 3. Modular Sub-App Routing
const api = new Hono();
api.route('/auth', authRoutes);
api.route('/transactions', transactionRoutes);
api.route('/stream', streamRoutes);

app.route('/api', api);
app.route('/webhooks', webhookRoutes);

// 4. Unified 404 Not Found Handler
app.notFound((c) => {
  return c.json(
    {
      error: {
        message: `Route ${c.req.path} not found`,
        requestId: c.get('requestId'),
      },
    },
    404
  );
});

// 5. Centralized Error Handler (Consistent JSON Error Shape)
app.onError(async (err, c) => {
  const reqId = c.get('requestId');

  if (err instanceof HTTPException) {
    const message = err.message || (await err.getResponse().text());
    return c.json(
      {
        error: {
          message,
          requestId: reqId,
        },
      },
      err.status
    );
  }

  console.error(`[Error][${reqId}]`, err);
  return c.json(
    {
      error: {
        message: 'Internal server error',
        requestId: reqId,
      },
    },
    500
  );
});

export default app;
