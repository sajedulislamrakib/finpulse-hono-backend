# FinPulse Hono Backend API

Production-grade **Offline-First MFS & P2P Wallet Backend API** built with **Hono** (Web Standards), **TypeScript**, **SQLite + Drizzle ORM**, **Zod validation**, **JWT Auto-Refresh Auth**, **Idempotent Offline Sync Queue**, **Server-Sent Events (SSE)**, and **HMAC-SHA256 Bank Webhooks**.

Designed specifically as the backend engine for the **FinPulse** Flutter mobile client.

## Architecture & Engineering Highlights

- **Web-Standard Hono Core (`src/app.ts`):** Built on standard `Request` / `Response` APIs—portable across Node.js, Deno, Bun, and Cloudflare Workers without framework lock-in.
- **Persistent SQLite Storage (`src/db/`):** Uses `@libsql/client` + **Drizzle ORM** with integer cent/paisa arithmetic (`balance_cents`, `amount_cents`) to prevent floating-point rounding bugs in financial transactions.
- **Onion Middleware Stack:**
  - Built-in `logger()`, `requestId()`, `secureHeaders()`, and `cors()`.
  - Custom `timing` middleware injecting `X-Response-Time` headers on every response.
  - Custom `authGuard` verifying Bearer JWTs.
- **Centralized Error Handling & Zod Validation (`src/lib/validate.ts`):** All routes return a consistent `{ error: { message, requestId } }` JSON contract.
- **Idempotent Offline Sync Engine (`POST /api/transactions/sync`):** Accepts batches of offline queued transactions (`clientTxnId` UUIDs) from Flutter's local Drift database and prevents duplicate balance deductions on network retries.
- **Real-Time Live Stream (`GET /api/stream`):** Uses Hono's `streamSSE` to push live wallet balance snapshots and USD/BDT FX rate ticks to the mobile app.
- **HMAC-SHA256 Verified Webhooks (`POST /webhooks/bank`):** Reads raw body text (`c.req.text()`) and verifies `x-finpulse-signature` via `crypto.timingSafeEqual` before crediting deposits or processing refunds.

## Quick Start

```bash
# 1. Clone the repository
git clone https://github.com/sajedulislamrakib/finpulse-hono-backend.git
cd finpulse-hono-backend

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.example .env

# 4. Run development server (auto-creates SQLite DB & seeds demo wallet)
npm run dev

# 5. Run automated Vitest test suite
npm test
```

## API Endpoints Reference

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Issues short-lived **45s** `accessToken` + **7d** `refreshToken` (for testing Dio auto-refresh) |
| `POST` | `/api/auth/refresh` | Public | Exchanges `refreshToken` for a fresh `accessToken` |
| `GET` | `/api/transactions` | Bearer JWT | Paginated & searchable ledger (`?page=1&limit=10&search=`). Supports `x-simulate-error: true` header for testing Dio retry backoff |
| `GET` | `/api/transactions/:id` | Bearer JWT | Fetches single transaction details |
| `POST` | `/api/transactions/sync` | Bearer JWT | Idempotent batch sync endpoint for Flutter offline queue |
| `GET` | `/api/stream?token=...` | Query JWT | Real-time SSE stream for live wallet balance & FX ticker |
| `POST` | `/webhooks/bank` | HMAC Sig | Server-to-server bank deposit & refund webhook |
