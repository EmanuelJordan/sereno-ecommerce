# Security

Security was a first-class design goal for Sereno, and the posture is **enforced by the test
suite**: the classic web attacks are encoded as regression tests that turn red if a protection
ever regresses. Everything here runs locally against the app on every push — no external target,
no live environment, no production detail.

## Attack classes covered as automated tests

| Area | What is asserted | Where |
|------|------------------|-------|
| **Payment webhook forgery** | Missing / wrong / tampered HMAC over the raw body → `401`; unknown provider → `404`; oversized body → `413`; a replayed event → idempotent no-op (stock never double-decremented, no duplicate e-mail) | `checkout.test.ts` |
| **IDOR / authorization** | User A cannot read B's order or route (`403/404`, and the *same* response for "missing" vs "forbidden" — no existence oracle); admin routes reject anonymous (`401`) and `CUSTOMER` (`403`) on both read and mutation; the guard lives in every handler, not only the proxy | `security.test.ts`, `admin.test.ts` |
| **Auth abuse** | Login enumeration is constant-time (same code/message; a decoy Argon2 verify on the "no such user" path); brute force → `429` after N tries, **per account** so one victim's lockout can't lock others; a second per-IP bucket contains horizontal spraying; logout deletes the server-side session (a replayed token → `401`) | `security.test.ts`, `rate-limit.test.ts` |
| **Business-logic tampering** | Quantities ≤0 or >99 → `422`; mass-assignment of `totalCents` / `shippingCents` / `priceCents` … → `422` (every monetary value is recomputed from the database, shipping re-quoted by postal code); a coupon can never drive a total negative; installments >12 → `422`; oversell between checkout and payment flags for attention, never auto-cancels | `security.test.ts`, `checkout.test.ts`, `shipping-coupon.test.ts` |
| **SQLi / stored XSS** | `?q` search treats `' OR '1'='1`, wildcards and `'; DROP TABLE …; --` as literals (parameterized Prisma `contains` + an `escapeLike` that fixes wildcard semantics); no raw SQL anywhere; a product name containing `<script>` round-trips as JSON data (`application/json`), never served as executable HTML | `security.test.ts` |
| **Security headers** | `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, a restrictive `Permissions-Policy`, HSTS (2 years, preload), and a **per-request nonce CSP** (`script-src` strict: nonce + `strict-dynamic`, no `unsafe-inline`) | `headers.test.ts`, `proxy.test.ts` |

Roughly two dozen attack scenarios stay green as permanent regressions. Run them with:

```bash
pnpm test          # includes the security suites
pnpm security      # dependency audit (SCA) + secret scan + OSV, skipping any scanner not installed
```

## Supply-chain & secret hygiene

- `pnpm audit --prod` gates the build on **High/Critical** advisories; `osv-scanner` covers the lockfile.
- A secret scan (gitleaks) runs over the tree; `.env` has been git-ignored since the first commit —
  configuration is documented and validated in [`src/env.ts`](../src/env.ts), never by shipping real values.
- CPF is stored **encrypted at rest** (AES-256-GCM); sessions are an opaque token persisted as a
  SHA-256 hash; an LGPD `anonymizeUser` scrubs PII while preserving the append-only fiscal/audit trail.

## Production hardening (generic checklist)

Deliberately kept free of any environment-specific detail. The deployment runs behind a reverse
proxy with automatic TLS; the database is never published to the host (internal Docker network
only); the container runs as a **non-root** user; secrets live in a `600`-permission `.env` on the
host, never baked into an image or committed; maintenance endpoints are gated by a constant-time
bearer secret; and rate limiting is in-memory by default with a Redis-backed interface ready for
multi-node.
