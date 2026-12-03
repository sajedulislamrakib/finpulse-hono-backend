import { Hono } from 'hono';
import { z } from 'zod';
import { desc, eq, like, or, and, sql } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { authGuard } from '../middleware/auth.js';
import { validate } from '../lib/validate.js';
import { db } from '../db/index.js';
import { users, transactions } from '../db/schema.js';

const app = new Hono();

// Protect all transaction routes with JWT Auth Guard
app.use('*', authGuard);

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  search: z.string().optional(),
  type: z.enum(['SEND_MONEY', 'CASH_IN', 'BANK_DEPOSIT', 'REFUND']).optional(),
});

const syncBatchSchema = z.object({
  pendingTransactions: z
    .array(
      z.object({
        clientTxnId: z.string().min(4, 'clientTxnId is required for idempotency'),
        type: z.enum(['SEND_MONEY', 'CASH_IN']),
        amountCents: z.number().int().min(100, 'Minimum amount is 100 cents (1.00)'),
        recipient: z.string().min(2),
        note: z.string().optional(),
        createdAt: z.string().datetime().optional(),
      })
    )
    .min(1)
    .max(50),
});

// GET /api/transactions -> Paginated history + Search + Simulated 500 error header for Retry testing
app.get('/', validate('query', querySchema), async (c) => {
  if (c.req.header('x-simulate-error') === 'true') {
    throw new HTTPException(500, { message: 'Simulated upstream failure for Dio Retry test' });
  }

  const jwtUser = c.get('user');
  const { page, limit, search, type } = c.req.valid('query');

  const user = await db.query.users.findFirst({
    where: eq(users.id, jwtUser.sub),
  });
  if (!user) {
    throw new HTTPException(404, { message: 'User wallet not found' });
  }

  const filters = [eq(transactions.userId, user.id)];
  if (type) {
    filters.push(eq(transactions.type, type));
  }
  if (search && search.trim().length > 0) {
    const pattern = `%${search.trim()}%`;
    filters.push(
      or(like(transactions.recipient, pattern), like(transactions.note, pattern))!
    );
  }

  const whereClause = and(...filters);

  const countResult = await db
    .select({ count: sql<number>`count(*)` })
    .from(transactions)
    .where(whereClause);

  const totalItems = Number(countResult[0]?.count ?? 0);
  const offset = (page - 1) * limit;

  const items = await db
    .select()
    .from(transactions)
    .where(whereClause)
    .orderBy(desc(transactions.createdAt))
    .limit(limit)
    .offset(offset);

  return c.json({
    wallet: {
      userId: user.id,
      balanceCents: user.balanceCents,
    },
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
    data: items,
  });
});

// GET /api/transactions/:id -> Fetch single transaction by ID
app.get('/:id', async (c) => {
  const jwtUser = c.get('user');
  const id = c.req.param('id');

  const txn = await db.query.transactions.findFirst({
    where: and(eq(transactions.id, id), eq(transactions.userId, jwtUser.sub)),
  });

  if (!txn) {
    throw new HTTPException(404, { message: 'Transaction not found' });
  }

  return c.json(txn);
});

// POST /api/transactions/sync -> Idempotent Offline Queue Sync Engine
app.post('/sync', validate('json', syncBatchSchema), async (c) => {
  const jwtUser = c.get('user');
  const { pendingTransactions } = c.req.valid('json');

  const user = await db.query.users.findFirst({
    where: eq(users.id, jwtUser.sub),
  });
  if (!user) {
    throw new HTTPException(404, { message: 'User wallet not found' });
  }

  let currentBalance = user.balanceCents;
  const results: Array<{
    clientTxnId: string;
    serverId?: string;
    status: 'SYNCED' | 'ALREADY_SYNCED' | 'INSUFFICIENT_FUNDS';
  }> = [];

  for (const item of pendingTransactions) {
    // 1. Idempotency Check: Prevents double deduction on network retry
    const existingTxn = await db.query.transactions.findFirst({
      where: eq(transactions.clientTxnId, item.clientTxnId),
    });

    if (existingTxn) {
      results.push({
        clientTxnId: item.clientTxnId,
        serverId: existingTxn.id,
        status: 'ALREADY_SYNCED',
      });
      continue;
    }

    // 2. Balance Check for outgoing P2P transfers
    if (item.type === 'SEND_MONEY' && currentBalance < item.amountCents) {
      results.push({
        clientTxnId: item.clientTxnId,
        status: 'INSUFFICIENT_FUNDS',
      });
      continue;
    }

    if (item.type === 'SEND_MONEY') {
      currentBalance -= item.amountCents;
    } else {
      currentBalance += item.amountCents;
    }

    const serverId = `txn_${crypto.randomUUID().slice(0, 12)}`;
    const now = item.createdAt || new Date().toISOString();

    await db.insert(transactions).values({
      id: serverId,
      clientTxnId: item.clientTxnId,
      userId: user.id,
      type: item.type,
      amountCents: item.amountCents,
      recipient: item.recipient,
      status: 'SYNCED',
      note: item.note ?? null,
      createdAt: now,
    });

    results.push({
      clientTxnId: item.clientTxnId,
      serverId,
      status: 'SYNCED',
    });
  }

  await db
    .update(users)
    .set({ balanceCents: currentBalance })
    .where(eq(users.id, user.id));

  return c.json(
    {
      message: 'Offline batch sync processed',
      balanceCents: currentBalance,
      results,
    },
    201
  );
});

export default app;
