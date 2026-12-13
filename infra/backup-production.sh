#!/usr/bin/env bash
# Run as the same operator as production.sh. Only the public age recipient is needed.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
: "${AGE_RECIPIENT:?Set the public age recipient first}"
command -v age >/dev/null
project="$PWD"
folder="${ALTER_BACKUP_DIR:-/var/backups/alter}"
mkdir -p "$folder"
cd "$folder"
archive="alter-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
test ! -e "$archive"
# Write only ciphertext to disk. A failure leaves no verified checksum.
( cd "$project" && sh infra/production.sh exec -T postgres \
  pg_dump -U postgres -d alter -Fc --no-acl --no-owner ) \
  | age -r "$AGE_RECIPIENT" -o "$archive"
sha256sum "$archive" >"$archive.sha256"
sha256sum --check "$archive.sha256"
printf 'Backup and checksum ready in %s\n' "$folder"
