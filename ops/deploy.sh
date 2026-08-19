#!/usr/bin/env bash
# Sereno — deploy de produção. Roda NA VPS, de /opt/app.
#
# Uso: ops/deploy.sh <tag>
#   <tag> = SHA do commit publicado pelo CI no GHCR (ou "latest").
#
# Fluxo: grava a tag no .env → pull → migrações → up -d → espera o health.
# Se o health não responder, o script aborta e mostra a tag anterior para
# rollback (mesmo comando com a tag antiga). A tag vive no .env para que um
# `docker compose up -d` avulso suba sempre a versão implantada, não outra.
set -euo pipefail

TAG="${1:?uso: ops/deploy.sh <tag da imagem (sha do commit ou latest)>}"
cd "$(dirname "$0")/.."

COMPOSE=(docker compose -f docker-compose.prod.yml)
HEALTH_URL="https://your-domain.example/api/health"

PREVIOUS="$(grep -oP '^SERENO_TAG=\K.*' .env 2>/dev/null || true)"

# Atualiza a tag no .env (sed -i preserva o chmod 600).
if grep -q '^SERENO_TAG=' .env 2>/dev/null; then
  sed -i "s|^SERENO_TAG=.*|SERENO_TAG=${TAG}|" .env
else
  printf 'SERENO_TAG=%s\n' "$TAG" >> .env
fi

echo "==> pull das imagens (${TAG})"
"${COMPOSE[@]}" pull app migrate

echo "==> migrações"
"${COMPOSE[@]}" run --rm migrate

echo "==> subindo serviços"
"${COMPOSE[@]}" up -d

echo "==> aguardando health em ${HEALTH_URL}"
ok=""
for _ in $(seq 1 30); do
  if curl -fsS -m 5 "$HEALTH_URL" >/dev/null 2>&1; then
    ok=1
    break
  fi
  sleep 2
done

if [ -z "$ok" ]; then
  echo "!! health não respondeu em 60s — deploy NÃO confirmado."
  echo "   logs:     docker compose -f docker-compose.prod.yml logs app --tail 100"
  if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$TAG" ]; then
    echo "   rollback: ops/deploy.sh ${PREVIOUS}"
  fi
  exit 1
fi

docker image prune -f >/dev/null
echo "==> deploy ok (${TAG})"
