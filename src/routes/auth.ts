import { Hono } from 'hono';
import { sign, verify } from 'hono/jwt';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { validate } from '../lib/validate.js';
import { db } from '../db/index.js';
import { users } from '../db/schema.js';
import { env } from '../env.js';

const app = new Hono();

const loginSchema = z.object({
  phone: z.string().min(11, 'Phone number must be at least 11 digits').default('01700000000'),
  name: z.string().min(2).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10, 'Refresh token is required'),
});

// POST /api/auth/login -> Issues short-lived (45s) Access Token + 7d Refresh Token
app.post('/login', validate('json', loginSchema), async (c) => {
  const { phone, name } = c.req.valid('json');

  let user = await db.query.users.findFirst({
    where: eq(users.phone, phone),
  });

  if (!user) {
    const newUserId = `usr_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    await db.insert(users).values({
      id: newUserId,
      phone,
      name: name || 'FinPulse User',
      balanceCents: 2500000, // 25,000.00 BDT initial credit
      createdAt: now,
    });
    user = await db.query.users.findFirst({ where: eq(users.id, newUserId) });
  }

  const nowSec = Math.floor(Date.now() / 1000);

  // Short 45-second TTL intentionally configured to test Flutter Dio Auto-Refresh Interceptor
  const accessToken = await sign(
    {
      sub: user!.id,
      phone: user!.phone,
      name: user!.name,
      exp: nowSec + 45,
    },
    env.JWT_ACCESS_SECRET,
    'HS256'
  );

  const refreshToken = await sign(
    {
      sub: user!.id,
      phone: user!.phone,
      name: user!.name,
      exp: nowSec + 60 * 60 * 24 * 7,
    },
    env.JWT_REFRESH_SECRET,
    'HS256'
  );

  return c.json({
    user: {
      id: user!.id,
      phone: user!.phone,
      name: user!.name,
      balanceCents: user!.balanceCents,
    },
    accessToken,
    refreshToken,
    expiresInSeconds: 45,
  });
});

// POST /api/auth/refresh -> Exchanges valid Refresh Token for a fresh Access Token
app.post('/refresh', validate('json', refreshSchema), async (c) => {
  const { refreshToken } = c.req.valid('json');

  try {
    const decoded = await verify(refreshToken, env.JWT_REFRESH_SECRET, 'HS256');
    const nowSec = Math.floor(Date.now() / 1000);

    const newAccessToken = await sign(
      {
        sub: decoded.sub,
        phone: decoded.phone,
        name: decoded.name,
        exp: nowSec + 45,
      },
      env.JWT_ACCESS_SECRET,
      'HS256'
    );

    return c.json({
      accessToken: newAccessToken,
      expiresInSeconds: 45,
    });
  } catch {
    throw new HTTPException(401, { message: 'Invalid or expired refresh token' });
  }
});

export default app;
