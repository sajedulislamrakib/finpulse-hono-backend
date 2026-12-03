import { createMiddleware } from 'hono/factory';
import { verify } from 'hono/jwt';
import { HTTPException } from 'hono/http-exception';
import { env } from '../env.js';

export type JwtUserPayload = {
  sub: string;
  phone: string;
  name: string;
  exp: number;
};

export const authGuard = createMiddleware<{
  Variables: {
    user: JwtUserPayload;
  };
}>(async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new HTTPException(401, { message: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.slice(7);
  try {
    const payload = (await verify(token, env.JWT_ACCESS_SECRET, 'HS256')) as JwtUserPayload;
    c.set('user', payload);
    await next();
  } catch {
    // Returns 401 when 30s access token expires so Flutter Dio QueuedInterceptor triggers refresh
    throw new HTTPException(401, { message: 'Access token expired or invalid' });
  }
});
