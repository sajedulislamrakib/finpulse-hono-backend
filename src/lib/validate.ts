import { zValidator } from '@hono/zod-validator';
import { HTTPException } from 'hono/http-exception';
import type { ValidationTargets } from 'hono';
import type { ZodType } from 'zod';

export function validate<T extends keyof ValidationTargets, S extends ZodType>(
  target: T,
  schema: S
) {
  return zValidator(target, schema, (result) => {
    if (!result.success) {
      const message = result.error.issues
        .map((issue) => `${issue.path.join('.') || 'field'}: ${issue.message}`)
        .join(', ');
      throw new HTTPException(400, { message });
    }
  });
}
