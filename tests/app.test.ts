import { describe, it, expect, beforeAll } from 'vitest';
import { createHmac } from 'node:crypto';
import app from '../src/app.js';
import { initDatabase } from '../src/db/index.js';

beforeAll(async () => {
  await initDatabase();
});

describe('FinPulse Hono API', () => {
  let accessToken = '';

  it('logs in and returns short-lived accessToken and refreshToken', async () => {
    const res = await app.request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '01700000000' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.accessToken).toBeDefined();
    expect(body.refreshToken).toBeDefined();
    accessToken = body.accessToken;
  });

  it('syncs offline transactions idempotently without double deduction', async () => {
    const payload = {
      pendingTransactions: [
        {
          clientTxnId: 'offline-txn-unique-999',
          type: 'SEND_MONEY',
          amountCents: 100000, // 1,000.00 BDT
          recipient: '01811111111',
          note: 'Offline transfer test',
        },
      ],
    };

    // First sync request
    const firstRes = await app.request('/api/transactions/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    });
    expect(firstRes.status).toBe(201);
    const firstBody = await firstRes.json();
    expect(firstBody.results[0].status).toBe('SYNCED');
    const balanceAfterFirst = firstBody.balanceCents;

    // Duplicate retry request with same clientTxnId
    const secondRes = await app.request('/api/transactions/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    });
    expect(secondRes.status).toBe(201);
    const secondBody = await secondRes.json();
    expect(secondBody.results[0].status).toBe('ALREADY_SYNCED');
    expect(secondBody.balanceCents).toBe(balanceAfterFirst);
  });

  it('rejects webhook requests with missing or invalid HMAC signature', async () => {
    const res = await app.request('/webhooks/bank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId: 'evt_1' }),
    });
    expect(res.status).toBe(400);
  });

  it('processes valid HMAC-signed bank deposit webhook', async () => {
    const rawBody = JSON.stringify({
      eventId: 'evt_bank_deposit_001',
      eventType: 'bank.deposit.completed',
      phone: '01700000000',
      amountCents: 250000,
      senderBank: 'BRAC Bank',
    });

    const sig = createHmac('sha256', 'whsec_test_webhook_secret_123456')
      .update(rawBody)
      .digest('hex');

    const res = await app.request('/webhooks/bank', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-finpulse-signature': sig,
      },
      body: rawBody,
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);
    expect(body.transactionId).toBeDefined();
  });
});
