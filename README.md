# Sereno

**A full-stack e-commerce store for a Brazilian blue-light-glasses brand.** Catalogue, cart,
guest and account checkout, a real payment/shipping integration behind swappable providers,
an admin back-office with an audit log, LGPD anonymization, and a self-conducted penetration
test. Built with Next.js 16, Prisma 7 and PostgreSQL — and it runs end to end with **zero
third-party credentials** thanks to mock providers.

> 🇧🇷 [Leia em português](./README.pt-BR.md)

> **Note on data & credentials.** This is a portfolio copy of a real store. A personal customer
> story and its photos were replaced with generic brand content and demo images; the dispatch
> postal code and a local machine path were genericized; every secret lives only in `.env` (never
> committed). No real personal data or credentials are
> present in this repository or its history.

---

## Screenshots

| Storefront | Checkout (address, shipping, installments) | Paid order in admin |
|---|---|---|
| ![Home](docs/screenshots/01-home.png) | ![Checkout](docs/screenshots/02-checkout.png) | ![Admin order](docs/screenshots/03-admin-pedido.png) |

## What makes it interesting

- **Swappable gateway providers with mocks** — payments, shipping and email each sit behind an
  interface with a `MockProvider` and a registry that selects the real one by env var. Adding a real
  gateway is *one adapter + one registry entry*; the whole purchase flow runs offline against the
  mocks. (Real ones: Appmax for payments, Melhor Envio for shipping.)
- **An order state machine on atomic claims** — every transition is an
  `updateMany where status=<current>` (a `findUnique` is not a lock). `markOrderPaid` is the single
  idempotent confirmation path for both synchronous card and webhook; stock only ever moves through a
  `StockMovement` ledger; a paid order is never auto-cancelled (an oversell raises `needsAttention`).
- **Security built in per layer** — own Argon2id sessions (the DB stores only a token's SHA-256),
  strict-zod + origin-check (CSRF) + rate limit on every mutation, an HMAC-over-raw-body payment
  webhook with idempotency, a nonce CSP, AES-256-GCM for CPF, and an LGPD `anonymizeUser` that scrubs
  PII while preserving fiscal history. Prices, shipping and totals are **always** recomputed
  server-side; public DTOs never leak exact stock or internal ids (cuid PKs, anti-IDOR).
- **Security enforced by tests** — [docs/SECURITY.md](docs/SECURITY.md) documents ~two dozen
  web-attack classes (IDOR, webhook forgery, auth abuse, business-logic tampering, SQLi/XSS) encoded
  as regression tests that run on every push, plus dependency (SCA), secret and OSV scans.

See **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** for the full design.

## Tech stack

Next.js 16 (App Router, TypeScript strict, `noUncheckedIndexedAccess`) · React 19 · Prisma 7 +
`@prisma/adapter-pg` + PostgreSQL 16 · Argon2id · Vitest 4 (unit + integration) · pino · zod v4 ·
pnpm · Docker · Caddy (ops).

## Getting started

**Prerequisites:** Node ≥ 20 (CI uses 22), pnpm, Docker Desktop.

```bash
docker compose up -d          # Postgres (host 5433) + Mailpit (UI :8025)
pnpm install
# create .env — src/env.ts documents & validates every variable; mocks are the defaults
pnpm db:migrate:deploy        # apply migrations
pnpm db:seed                  # catalogue + admin + coupon (idempotent)
pnpm dev                      # http://localhost:3000  (health: /api/health)
```

Payments and shipping default to **mock** providers, so checkout works with no external accounts.
To drive a paid order end to end in dev: `POST /api/dev/payments/simulate` fires a genuinely-signed
mock webhook. The seed's dev admin credentials come from `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`
(dev defaults; the seed is **fail-closed in production** — it refuses to run without them).

All variables are documented and validated by [`src/env.ts`](./src/env.ts) — the single zod schema (fail-closed in production).

## Testing

```bash
pnpm test            # unit + integration
pnpm test:unit       # pure unit (no DB)
pnpm test:integration# against the sereno_test database (needs the compose Postgres)
pnpm typecheck       # next typegen && tsc --noEmit
pnpm security        # pnpm audit --prod + gitleaks + osv-scanner
```

**45 test files, ~400 cases.** Route handlers are tested as pure functions
(`POST(new Request(...))`); the integration project runs serially against a real Postgres, migrating
via `globalSetup` and truncating between cases (with a safeguard that refuses any database not named
`*_test`). Permanent security suites cover webhook forgery, headers and hardening. CI
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs lint → typecheck → build → migrate →
seed → the full suite on every push.

## Project structure

```
src/
  app/(site)/     public storefront (navbar + footer route group)
  app/(legal)/    policy pages
  app/admin/      back-office
  app/api/        thin route-handler adapters (validate → service → envelope)
  server/         the business layer:
    payments/{mock,appmax}/  shipping/{mock,melhorenvio}/  email/   (provider interfaces + registry)
    services/  auth/  security/  admin/  lgpd/  http/  maintenance/
  lib/            pure utils (money in integer cents, dates, api-response, masks)
  env.ts          the single zod-validated env schema (fail-closed in production)
  tests/{unit,integration}
prisma/           schema, migrations, seed
ops/              Caddyfile, deploy.sh, backup.sh, crontab.example
docs/             ARCHITECTURE.md, SECURITY.md, FRETE.md
```

## License

[MIT](./LICENSE) © Emanuel Jordan
