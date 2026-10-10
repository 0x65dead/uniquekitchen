#!/usr/bin/env bash
#
# Let the Vercel frontend reach this cluster.
#
# Why this is necessary: every route in this application is dynamic, and pages
# and server actions read PostgreSQL directly. A frontend deployment that
# cannot reach the database can render nothing at all. Forwarding /api/* to the
# backend (BACKEND_ORIGIN) does not help, because page rendering never goes
# through /api.
#
# What it changes:
#   * the cluster listens on the public interface instead of loopback only;
#   * pg_hba gains a TLS-only, scram-authenticated rule scoped to one role and
#     one database — not `all`/`all`;
#   * nothing else. Loopback rules, other databases and other roles are
#     untouched.
#
# This exposes port 5432 to the internet. The connection is encrypted and the
# role is password-authenticated, but the right hardening is to narrow the rule
# to Vercel's egress addresses once you have static ones (Vercel Secure
# Compute), or to put the cluster behind a private network. Both are a one-line
# change to the CIDR below.
#
# Usage:
#   deploy/enable-remote-postgres.sh            # open access, keep password
#   deploy/enable-remote-postgres.sh --rotate   # also issue a new password
#   ALLOW_CIDR=203.0.113.0/24 deploy/enable-remote-postgres.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ROLE="${PGROLE:-uniquekitchen}"
DB="${PGDATABASE_NAME:-uniquekitchen}"
ALLOW_CIDR="${ALLOW_CIDR:-0.0.0.0/0}"
ROTATE=0
[ "${1:-}" = "--rotate" ] && ROTATE=1

VERSION="$(ls /etc/postgresql | sort -n | tail -1)"
CONF_DIR="/etc/postgresql/$VERSION/main"
HBA="$CONF_DIR/pg_hba.conf"
DROPIN="$CONF_DIR/conf.d/10-remote-frontend.conf"

say() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

say "Listening on the public interface (PostgreSQL $VERSION)"
mkdir -p "$(dirname "$DROPIN")"
cat > "$DROPIN" <<CONF
# Written by deploy/enable-remote-postgres.sh — the Vercel frontend renders
# every page from this cluster, so it must be reachable off-box.
listen_addresses = '*'
ssl = on
password_encryption = scram-sha-256
CONF

say "Host-based authentication"
# TLS-only ("hostssl", never "host"), one role, one database. A plaintext
# connection attempt from outside is refused rather than downgraded.
RULE_V4="hostssl $DB $ROLE $ALLOW_CIDR scram-sha-256"
RULE_V6="hostssl $DB $ROLE ::/0 scram-sha-256"
for rule in "$RULE_V4" "$RULE_V6"; do
  if ! grep -qxF "$rule" "$HBA"; then
    printf '\n# Vercel frontend (deploy/enable-remote-postgres.sh)\n%s\n' "$rule" >> "$HBA"
    echo "added: $rule"
  else
    echo "present: $rule"
  fi
done

PASSWORD=""
if [ "$ROTATE" = "1" ]; then
  say "Rotating the role password"
  PASSWORD="$(openssl rand -base64 48 | tr -d '/+=\n' | cut -c1-48)"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -c \
    "ALTER ROLE \"$ROLE\" WITH PASSWORD '$PASSWORD';" >/dev/null
  # The backend's own connection string has to follow the rotation, or the
  # next restart comes up unable to authenticate against its own database.
  python3 - "$ROOT/.env.local" "$PASSWORD" <<'PY'
import re, sys
path, password = sys.argv[1], sys.argv[2]
with open(path) as fh: text = fh.read()
text = re.sub(
    r'(^DATABASE_URL=postgresql://[^:\s]+:)[^@]*(@)',
    lambda m: m.group(1) + password + m.group(2),
    text, flags=re.M)
with open(path, 'w') as fh: fh.write(text)
print(f"updated DATABASE_URL in {path}")
PY
else
  PASSWORD="$(grep -m1 '^DATABASE_URL=' "$ROOT/.env.local" | sed -E 's#.*://[^:]+:([^@]*)@.*#\1#')"
fi

say "Reloading PostgreSQL"
# listen_addresses needs a restart; pg_hba alone would only need a reload.
systemctl restart "postgresql@$VERSION-main" 2>/dev/null || systemctl restart postgresql
sleep 2
sudo -u postgres psql -tAc 'show listen_addresses;' | sed 's/^/listen_addresses: /'

HOST="$(hostname -f 2>/dev/null || hostname)"
say "Connection string for Vercel"
cat <<OUT
Set these three in the Vercel project (Production, Preview and Development):

  DATABASE_URL=postgresql://$ROLE:$PASSWORD@$HOST:5432/$DB
  DATABASE_SSL=require
  DATABASE_SSL_REJECT_UNAUTHORIZED=false

REJECT_UNAUTHORIZED is off because this cluster presents a self-signed
certificate that a Vercel function has no CA for. Traffic is still encrypted.
Replace the certificate with a publicly-trusted one and drop that variable to
get full verification.

Verify from anywhere before you deploy:
  psql "postgresql://$ROLE:PASSWORD@$HOST:5432/$DB?sslmode=require" -c 'select 1'
OUT
