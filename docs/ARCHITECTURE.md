# Architecture

Sereno is a full-stack Next.js 16 storefront on PostgreSQL. Security and correctness were the
design priorities; this document captures the layering and the invariants. The running plan and
per-phase decisions live in [PLANO.md](./PLANO.md); the self-conducted security report is in
[PENTEST.md](./PENTEST.md).

## Layers

The canonical rule: **all business logic lives in `src/server/`**. Route handlers in `src/app/api/`
are thin adapters — validate with a strict zod schema, call a service, respond in the envelope.
Pages (`(site)`, `(legal)`, `/checkout`, `/admin`, `/login`) are server-rendered and call services;
they **never** import Prisma directly.

Every mutation handler follows the same skeleton, in this order:

```ts
const originError = checkOrigin(req); if (originError) return originError;   // CSRF
const limit = await rateLimiter.check(key(req)); if (!limit.ok) return rateLimited(limit);
const parsed = await parseBody(req, schema); if (!parsed.ok) return parsed.response;
try { return noStore(ok(await service(parsed.data))); }
catch (err) { if (err instanceof ServiceError) return fail(err.code, err.message, err.status); throw err; }
```

- `src/server/http/` — the helpers behind that skeleton: `parseBody` (16 KB cap before buffering),
  `readCappedRawBody` (raw webhook body), the response helpers, and client-IP selection.
- `src/server/services/` — catalog, cart, checkout, order, coupon, inventory. Domain errors are
  `ServiceError` (a code that the handler maps to an HTTP status).
- `src/server/auth/` — **own sessions** (opaque token; the database stores only its SHA-256),
  Argon2id hashing, and guards (`requireUserRequest`/`requireAdminRequest` for handlers,
  `requireUser`/`requireAdmin` for Server Components). `src/proxy.ts` (Next 16's renamed middleware)
  is optimistic `/admin` UX plus a nonce CSP only — real authorization is always in the guards.
- `src/server/security/` — a swappable async rate limiter (memory, Redis-ready), origin-check
  (CSRF), AES-256-GCM crypto for CPF, and security headers.
- `src/server/lgpd/anonymize.service.ts` — `anonymizeUser` overwrites the user's PII **and** the PII
  snapshots on their orders, preserving the fiscal history.

## The provider abstraction (payments, shipping, email)

The most reused idea in the codebase: gateways sit behind an interface with a mock implementation.

- `src/server/payments/` defines a `PaymentProvider` interface (`types.ts`), a
  `MockPaymentProvider`, and a `registry.ts` that selects the implementation by the
  `PAYMENT_PROVIDER` env var. **A real gateway is one new adapter plus a registry entry.** The real
  one is Appmax; the mock lets the entire checkout run offline.
- `src/server/shipping/` follows the same shape (`SHIPPING_PROVIDER`); the real one is Melhor Envio
  (CEP-based quoting with an economy/express curation and a table fallback — see [FRETE.md](./FRETE.md)).
- `src/server/email/` too (SMTP vs. in-memory).

This is what makes the whole purchase flow testable and runnable with zero third-party credentials.

## Order state machine

Every transition (`services/order.state.ts`) uses an **atomic claim**
(`updateMany where status=<current>` — a `findUnique` is not a lock). `markOrderPaid` is the single
confirmation path for both synchronous card and webhook: a conditional atomic stock decrement (no
prior reservation), a `StockMovement` ledger row, coupon redemption, and a post-commit email. It is
idempotent; a paid order is never auto-cancelled (an oversell flips `needsAttention` instead). Stock
changes **only** through the `StockMovement` ledger, never by setting `stockQuantity` directly.

## Payment webhook — the highest-risk surface

`/api/webhooks/payments/[provider]` authenticates by an **HMAC over the raw body**; idempotency is a
`PaymentEvent` unique `(provider, externalEventId)`. In dev, `POST /api/dev/payments/simulate` fires
a genuinely-signed mock webhook so the confirmation path can be exercised end to end.

The maintenance sweep (`POST /api/cron/sweep`) cancels expired PENDING orders and clears abandoned
guest carts. It is authenticated by `Authorization: Bearer $CRON_SECRET` in a constant-time
comparison — no session, no origin-check (the caller is the cron) — and without `CRON_SECRET` it
returns 503, never open by omission.

## Prisma 7

The client is generated to `src/generated/prisma` (gitignored, recreated on `postinstall`; import
from `@/generated/prisma/client`). A driver adapter (`@prisma/adapter-pg`) is mandatory
(`src/server/db.ts`). The datasource URL lives in `prisma.config.ts`, not the schema; `NODE_ENV=test`
switches to `TEST_DATABASE_URL` (the `sereno_test` database).

## Conventions that are load-bearing

- **Money is always integer cents** (`src/lib/money.ts`) — never a float.
- Dates are UTC in the database, displayed in `America/Sao_Paulo`.
- API responses use the `{ ok, data | error }` envelope.
- Environment variables are read **only** through `src/env.ts` (zod-validated); new vars go into
  both `env.ts` and `.env.example`, and secrets are never committed.
- **Never trust the client:** price, shipping, discount and total are always recomputed from the
  database on the server; public DTOs never leak exact stock (only `inStock`) or internal ids
  (primary keys are cuids — anti-IDOR).
- Every API mutation: strict zod + origin-check + rate limit. A guest order lookup requires the
  e-mail, or it 404s rather than leaking existence.

## Testing

Vitest with two projects: **unit** (pure, any `src/**/*.test.ts` outside integration) and
**integration** (`src/tests/integration/`, run serially against `sereno_test`, migrated via
`globalSetup` and truncated between cases, with a safeguard that refuses to truncate a database not
named `*_test`). Route handlers are tested as pure functions (`POST(new Request(...))`). Permanent
security suites include `security.test.ts`, webhook forgery in `checkout.test.ts`, `hardening.test.ts`
and `headers.test.ts`. CI runs lint, typecheck, build, migrate, seed and the full suite on every push.
