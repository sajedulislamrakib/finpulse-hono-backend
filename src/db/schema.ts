import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  phone: text('phone').notNull().unique(),
  name: text('name').notNull(),
  balanceCents: integer('balance_cents').notNull().default(5000000), // 50,000.00 BDT stored in paisa/cents
  createdAt: text('created_at').notNull(),
});

export const transactions = sqliteTable('transactions', {
  id: text('id').primaryKey(),
  clientTxnId: text('client_txn_id').notNull().unique(), // Idempotency key from Flutter Drift DB
  userId: text('user_id').notNull().references(() => users.id),
  type: text('type', { enum: ['SEND_MONEY', 'CASH_IN', 'BANK_DEPOSIT', 'REFUND'] }).notNull(),
  amountCents: integer('amount_cents').notNull(),
  recipient: text('recipient').notNull(),
  status: text('status', { enum: ['PENDING', 'SYNCED', 'FAILED', 'REFUNDED'] }).notNull(),
  note: text('note'),
  createdAt: text('created_at').notNull(),
});

export type User = typeof users.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
