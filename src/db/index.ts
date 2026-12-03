import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import * as schema from './schema.js';
import { eq } from 'drizzle-orm';

const client = createClient({
  url: process.env.DATABASE_URL || 'file:finpulse.db',
});

export const db = drizzle(client, { schema });

export async function initDatabase() {
  await client.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      balance_cents INTEGER NOT NULL DEFAULT 5000000,
      created_at TEXT NOT NULL
    );
  `);

  await client.execute(`
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      client_txn_id TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id),
      type TEXT NOT NULL,
      amount_cents INTEGER NOT NULL,
      recipient TEXT NOT NULL,
      status TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );
  `);

  // Seed default demo user for instant mobile testing
  const defaultUserId = 'usr_demo_001';
  const existing = await db.query.users.findFirst({
    where: eq(schema.users.id, defaultUserId),
  });

  if (!existing) {
    const now = new Date().toISOString();
    await db.insert(schema.users).values({
      id: defaultUserId,
      phone: '01700000000',
      name: 'Sajedul Islam Rakib',
      balanceCents: 5000000, // 50,000.00 BDT
      createdAt: now,
    });

    await db.insert(schema.transactions).values({
      id: 'txn_seed_001',
      clientTxnId: 'init-seed-001',
      userId: defaultUserId,
      type: 'CASH_IN',
      amountCents: 5000000,
      recipient: 'Initial Wallet Deposit',
      status: 'SYNCED',
      note: 'Welcome balance',
      createdAt: now,
    });
  }
}
