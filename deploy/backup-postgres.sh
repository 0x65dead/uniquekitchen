#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="$BACKUP_DIR/uniquekitchen-$STAMP.dump"

umask 077
pg_dump --format=custom --no-owner --no-acl --file="$FILE" "$DATABASE_URL"
pg_restore --list "$FILE" >/dev/null
printf 'Backup created and archive integrity checked: %s\n' "$FILE"
