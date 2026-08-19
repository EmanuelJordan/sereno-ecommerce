# Sereno — imagem de produção (Next.js standalone, non-root).
#
# Multi-stage: (deps) instala com lockfile congelado; (builder) gera o client
# Prisma + `next build` (saída standalone); (runner) imagem enxuta que roda só o
# servidor traçado, como usuário sem privilégios. Base Debian slim (glibc) pela
# compatibilidade com os módulos nativos (@node-rs/argon2, pg).
#
# As migrações NÃO rodam na imagem do app — são passo de operação separado na
# VPS, via o stage `migrate` (o runner standalone não tem pnpm nem o CLI do
# Prisma). Com o compose de produção:
#   docker compose -f docker-compose.prod.yml run --rm migrate                 # migra
#   docker compose -f docker-compose.prod.yml run --rm migrate pnpm db:seed    # semeia (1ª vez)

# ── deps: instala dependências (com postinstall = prisma generate) ─────────────
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable
# pnpm-workspace.yaml é OBRIGATÓRIO aqui: carrega os overrides de segurança da
# Fase 9 (registrados no lockfile — sem o arquivo, o --frozen-lockfile falha com
# LOCKFILE_CONFIG_MISMATCH) e o allowBuilds dos postinstalls nativos (Prisma…).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# --frozen-lockfile: falha se o lockfile divergir (reprodutível, como o CI).
RUN pnpm install --frozen-lockfile

# ── migrate: operações de banco na VPS (migrate deploy / seed) ────────────────
# Reaproveita o deps: CLI do Prisma, tsx (seed) e o client gerado pelo
# postinstall já estão lá, junto de prisma/ e prisma.config.ts. Publicada como
# imagem própria (sereno-migrate) pelo CI; roda como serviço de profile "ops"
# no compose de produção — nunca sobe junto com o app.
FROM deps AS migrate
ENV NODE_ENV=production
CMD ["pnpm", "db:migrate:deploy"]

# ── builder: compila a aplicação ──────────────────────────────────────────────
FROM node:22-bookworm-slim AS builder
WORKDIR /app
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Segredos DUMMY só para o boot do src/env.ts passar durante o `next build`
# (nada real; o runtime recebe os valores verdadeiros por env do container).
ENV NODE_ENV=production
ENV APP_URL=http://localhost:3000
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
ENV CPF_ENCRYPTION_KEY=build-dummy-cpf-key-000000000000000
ENV SESSION_SECRET=build-dummy-session-secret-0000
ENV MOCK_WEBHOOK_SECRET=build-dummy-webhook-secret
# O client Prisma é gitignored/dockerignored — regenera no builder antes do build.
RUN pnpm exec prisma generate
RUN pnpm build

# ── runner: imagem final mínima (só o standalone) ─────────────────────────────
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# Não roda como root: usa o usuário `node` (uid 1000) já presente na imagem base.
# A saída standalone traz um server.js + node_modules traçado (inclui o client
# Prisma gerado, o adapter pg e o pino).
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
USER node
EXPOSE 3000
# Healthcheck nativo (a imagem slim não tem curl): o compose/orquestrador marca
# o container unhealthy se o app parar de responder (o /api/health checa o banco).
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]
