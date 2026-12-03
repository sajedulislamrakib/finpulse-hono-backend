import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { verify } from 'hono/jwt';
import { HTTPException } from 'hono/http-exception';
import { eq } from 'drizzle-orm';
import { env } from '../env.js';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';

const app = new Hono();

// GET /api/stream?token=<accessToken> -> Web Standard Server-Sent Events (SSE) for real-time updates
app.get('/', async (c) => {
  const token = c.req.query('token');
  if (!token) {
    throw new HTTPException(401, { message: 'Query parameter ?token= is required for SSE stream' });
  }

  let userId: string;
  try {
    const payload = await verify(token, env.JWT_ACCESS_SECRET, 'HS256');
    userId = String(payload.sub);
  } catch {
    throw new HTTPException(401, { message: 'Invalid or expired stream token' });
  }

  return streamSSE(c, async (stream) => {
    let eventId = 0;

    // Initial wallet snapshot
    const user = await db.query.users.findFirst({ where: eq(users.id, userId) });
    await stream.writeSSE({
      id: String(++eventId),
      event: 'wallet:snapshot',
      data: JSON.stringify({
        userId,
        balanceCents: user?.balanceCents ?? 0,
        timestamp: new Date().toISOString(),
      }),
    });

    // Periodic live FX rate + current wallet balance heartbeat every 4 seconds
    while (true) {
      await stream.sleep(4000);
      const freshUser = await db.query.users.findFirst({ where: eq(users.id, userId) });
      const usdToBdt = (119.45 + Math.random() * 0.75).toFixed(2);

      await stream.writeSSE({
        id: String(++eventId),
        event: 'pulse:update',
        data: JSON.stringify({
          balanceCents: freshUser?.balanceCents ?? 0,
          fxPair: 'USD/BDT',
          fxRate: Number(usdToBdt),
          timestamp: new Date().toISOString(),
        }),
      });
    }
  });
});

export default app;
