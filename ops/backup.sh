#!/usr/bin/env bash
# Sereno — backup diário do Postgres, CIFRADO antes de tocar o disco (os dumps
# contêm PII: nomes, e-mails, endereços; o CPF já está cifrado no banco).
#
# Pré-requisitos (uma vez, como root):
#   install -d -o sereno -g sereno -m 700 /var/backups/app
#   /etc/app/backup.pass (600, dono sereno): passphrase forte do backup.
#     ⚠ Guarde uma cópia OFFLINE da passphrase com o titular: backup sem a
#     chave não restaura; chave junto do dump não é cifra.
#
# Restore (teste obrigatório — docs/PENTEST.md §10, num banco descartável):
#   gpg --batch --passphrase-file /etc/app/backup.pass -d ARQUIVO.sql.gz.gpg \
#     | gunzip \
#     | docker compose -f docker-compose.prod.yml exec -T postgres \
#         psql -U sereno -d sereno_restore_test
set -euo pipefail
umask 077

cd "$(dirname "$0")/.."

DIR=/var/backups/app
PASS=/etc/app/backup.pass
STAMP="$(date -u +%Y-%m-%d)"
OUT="$DIR/sereno-$STAMP.sql.gz.gpg"

docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U sereno sereno \
  | gzip \
  | gpg --batch --yes --symmetric --cipher-algo AES256 \
        --passphrase-file "$PASS" -o "$OUT"

# Retenção: diários por 7 dias; os de DOMINGO ficam 28 dias (semanais).
find "$DIR" -name 'sereno-*.sql.gz.gpg' -mtime +28 -delete
find "$DIR" -name 'sereno-*.sql.gz.gpg' -mtime +7 -print0 |
  while IFS= read -r -d '' f; do
    [ "$(date -r "$f" +%u)" = "7" ] || rm -f "$f"
  done

echo "backup ok: $OUT ($(du -h "$OUT" | cut -f1))"
