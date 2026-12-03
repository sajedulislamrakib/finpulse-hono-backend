import { Hono } from 'hono';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { HTTPException } from 'hono/http-exception';
import { env } from '../env.js';
import { db } from '../db/index.js';
import { users, transactions } from '../db/schema.js';

const app = new Hono();

const webhookPayloadSchema = z.object({
  eventId: z.string().min(4),
  eventType: z.enum(['bank.deposit.completed', 'payment.refunded']),
  phone: z.string().default('01700000000'),
  amountCents: z.number().int().min(100),
  senderBank: z.string().default('BRAC Bank'),
  targetClientTxnId: z.string().optional(),
});

function verifyHmacSignature(rawBody: string, signatureHeader: string): boolean {
  const expected = createHmac('sha256', env.WEBHOOK_SECRET).update(rawBody).digest('hex');
  const sigBuffer = Buffer.from(signatureHeader, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');
  if (sigBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(sigBuffer, expectedBuffer);
}

// POST /webhooks/bank -> HMAC-SHA256 Verified & Idempotent Server-to-Server Webhook
app.post('/bank', async (c) => {
  const signature = c.req.header('x-finpulse-signature');
  if (!signature) {
    throw new HTTPException(400, { message: 'Missing x-finpulse-signature header' });
  }

  // Read exact raw body text before parsing (learned from LWS Hono course!)
  const rawBody = await c.req.text();
  if (!verifyHmacSignature(rawBody, signature)) {
    throw new HTTPException(400, { message: 'Invalid webhook HMAC signature' });
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawBody);
  } catch {
    throw new HTTPException(400, { message: 'Malformed JSON payload' });
  }

  const parsed = webhookPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new HTTPException(400, { message: 'Invalid webhook payload schema' });
  }

  const { eventId, eventType, phone, amountCents, senderBank, targetClientTxnId } = parsed.data;

  // Idempotency check using eventId
  const existing = await db.query.transactions.findFirst({
    where: eq(transactions.clientTxnId, eventId),
  });
  if (existing) {
    return c.json({ received: true, status: 'ALREADY_PROCESSED', transactionId: existing.id });
  }

  const user = await db.query.users.findFirst({ where: eq(users.phone, phone) });
  if (!user) {
    throw new HTTPException(404, { message: 'Target wallet user not found' });
  }

  if (eventType === 'bank.deposit.completed') {
    const newBalance = user.balanceCents + amountCents;
    const txnId = `txn_wh_${crypto.randomUUID().slice(0, 10)}`;

    await db.insert(transactions).values({
      id: txnId,
      clientTxnId: eventId,
      userId: user.id,
      type: 'BANK_DEPOSIT',
      amountCents,
      recipient: `Bank Deposit (${senderBank})`,
      status: 'SYNCED',
      note: 'Verified via HMAC Webhook',
      createdAt: new Date().toISOString(),
    });

    await db.update(users).set({ balanceCents: newBalance }).where(eq(users.id, user.id));

    return c.json({ received: true, transactionId: txnId, newBalanceCents: newBalance });
  }

  if (eventType === 'payment.refunded' && targetClientTxnId) {
    const targetTxn = await db.query.transactions.findFirst({
      where: eq(transactions.clientTxnId, targetClientTxnId),
    });
    if (!targetTxn || targetTxn.status === 'REFUNDED') {
      return c.json({ received: true, status: 'SKIPPED_OR_ALREADY_REFUNDED' });
    }

    const refundedBalance = user.balanceCents + targetTxn.amountCents;
    await db
      .update(transactions)
      .set({ status: 'REFUNDED' })
      .where(eq(transactions.id, targetTxn.id));
    await db.update(users).set({ balanceCents: refundedBalance }).where(eq(users.id, user.id));

    return c.json({ received: true, refundedTransactionId: targetTxn.id, newBalanceCents: refundedBalance });
  }

  return c.json({ received: true });
});

export default app;
