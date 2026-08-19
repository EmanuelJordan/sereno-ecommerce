# Sereno

**Uma loja e-commerce full-stack para uma marca brasileira de óculos bloqueadores de luz azul.**
Catálogo, carrinho, checkout como convidado ou com conta, integração real de pagamento/frete atrás
de providers trocáveis, um back-office admin com log de auditoria, anonimização LGPD e um teste de
invasão feito pelo próprio autor. Feito com Next.js 16, Prisma 7 e PostgreSQL — e roda de ponta a
ponta com **zero credenciais de terceiros**, graças aos providers mock.

> 🇬🇧 [Read in English](./README.md)

> **Sobre dados e credenciais.** Este é um repositório de portfólio de uma loja real. Uma história
> pessoal de cliente e suas fotos foram trocadas por conteúdo genérico de marca e imagens de
> demonstração; o CEP de origem e um caminho de máquina local foram genericizados; todo segredo vive
> apenas no `.env` (nunca versionado). Nenhum dado pessoal
> real ou credencial está presente neste repositório ou no seu histórico.

---

## Telas

| Vitrine | Checkout (endereço, frete, parcelas) | Pedido pago no admin |
|---|---|---|
| ![Home](docs/screenshots/01-home.png) | ![Checkout](docs/screenshots/02-checkout.png) | ![Admin](docs/screenshots/03-admin-pedido.png) |

## O que torna o projeto interessante

- **Providers de gateway trocáveis, com mocks** — pagamento, frete e e-mail ficam cada um atrás de
  uma interface com um `MockProvider` e um registry que escolhe o real por variável de ambiente.
  Adicionar um gateway real é *um adapter + uma entrada no registry*; todo o fluxo de compra roda
  offline contra os mocks. (Reais: Appmax para pagamento, Melhor Envio para frete.)
- **Máquina de estados de pedido com claim atômico** — toda transição é um
  `updateMany where status=<atual>` (um `findUnique` não é lock). `markOrderPaid` é o caminho único e
  idempotente de confirmação (cartão síncrono e webhook); o estoque só muda pelo ledger
  `StockMovement`; um pedido pago nunca é cancelado automaticamente (oversell vira `needsAttention`).
- **Segurança embutida por camada** — sessões próprias com Argon2id (o banco guarda só o SHA-256 do
  token), zod `.strict()` + origin-check (CSRF) + rate limit em toda mutação, webhook de pagamento com
  HMAC sobre o corpo cru e idempotência, CSP com nonce, AES-256-GCM para CPF, e um `anonymizeUser`
  (LGPD) que limpa PII preservando o histórico fiscal. Preço, frete e total são **sempre** recalculados
  no servidor; DTOs públicos nunca vazam estoque exato nem ids internos (PKs são cuid, anti-IDOR).
- **Segurança garantida por testes** — [docs/SECURITY.md](docs/SECURITY.md) documenta ~duas dúzias
  de classes de ataque web (IDOR, forja de webhook, abuso de auth, adulteração de lógica de negócio,
  SQLi/XSS) codificadas como testes de regressão que rodam a cada push, além de scans de dependência
  (SCA), segredos e OSV.

Veja **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** para o design completo.

## Stack

Next.js 16 (App Router, TS strict, `noUncheckedIndexedAccess`) · React 19 · Prisma 7 +
`@prisma/adapter-pg` + PostgreSQL 16 · Argon2id · Vitest 4 (unit + integração) · pino · zod v4 ·
pnpm · Docker · Caddy (ops).

## Como rodar

**Pré-requisitos:** Node ≥ 20 (o CI usa 22), pnpm, Docker Desktop.

```bash
docker compose up -d          # Postgres (host 5433) + Mailpit (UI :8025)
pnpm install
# crie o .env — src/env.ts documenta & valida cada variável; os mocks são o padrão
pnpm db:migrate:deploy        # aplica as migrations
pnpm db:seed                  # catálogo + admin + cupom (idempotente)
pnpm dev                      # http://localhost:3000  (health: /api/health)
```

Pagamento e frete usam providers **mock** por padrão, então o checkout funciona sem contas externas.
Para levar um pedido a pago no dev: `POST /api/dev/payments/simulate` dispara um webhook mock assinado
de verdade. As credenciais do admin de seed vêm de `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` (padrões
de dev; o seed é **fail-closed em produção** — recusa rodar sem elas).

Todas as variáveis estão documentadas e validadas por [`src/env.ts`](./src/env.ts) — o único schema zod (fail-closed em produção).

## Testes

```bash
pnpm test             # unit + integração
pnpm test:unit        # unit puro (sem banco)
pnpm test:integration # contra o banco sereno_test (exige o Postgres do compose)
pnpm typecheck        # next typegen && tsc --noEmit
pnpm security         # pnpm audit --prod + gitleaks + osv-scanner
```

**45 arquivos de teste, ~400 casos.** Route handlers são testados como funções puras
(`POST(new Request(...))`); o projeto de integração roda serial contra um Postgres real, migra via
`globalSetup` e trunca entre casos (com uma salvaguarda que recusa qualquer banco fora de `*_test`).
Suítes de segurança permanentes cobrem forja de webhook, headers e hardening. O CI
([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) roda lint → typecheck → build → migrate →
seed → suíte completa a cada push.

## Estrutura

```
src/
  app/(site)/     vitrine pública (route group com navbar + footer)
  app/(legal)/    páginas de política
  app/admin/      back-office
  app/api/        route handlers finos (validar → service → envelope)
  server/         a camada de negócio:
    payments/{mock,appmax}/  shipping/{mock,melhorenvio}/  email/   (interfaces + registry)
    services/  auth/  security/  admin/  lgpd/  http/  maintenance/
  lib/            utils puros (dinheiro em centavos inteiros, datas, api-response, masks)
  env.ts          o schema único de env validado com zod (fail-closed em produção)
  tests/{unit,integration}
prisma/           schema, migrations, seed
ops/              Caddyfile, deploy.sh, backup.sh, crontab.example
docs/             ARCHITECTURE.md, SECURITY.md, FRETE.md
```

## Licença

[MIT](./LICENSE) © Emanuel Jordan
