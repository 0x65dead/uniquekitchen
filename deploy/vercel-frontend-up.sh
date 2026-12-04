#!/usr/bin/env bash
#
# Deploy the frontend to Vercel from this checkout.
#
# The repository is the single source for both deployments; what makes this one
# a frontend is BACKEND_ORIGIN, which this script requires. Everything else is
# ordinary Vercel: link the project, push the environment, deploy.
#
# Connecting the GitHub repository in the Vercel dashboard instead is equally
# valid and gives you preview deployments per branch. In that case use this
# script only for the environment push (`--env-only`).
#
# Usage:
#   deploy/vercel-frontend-up.sh                 # env + production deploy
#   deploy/vercel-frontend-up.sh --env-only      # push environment, no deploy
#   deploy/vercel-frontend-up.sh --preview       # deploy a preview build
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/.env.vercel}"
MODE="${1:-deploy}"
cd "$ROOT"

say() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

command -v vercel >/dev/null || { say "Installing the Vercel CLI"; npm install -g vercel@latest; }

vercel whoami >/dev/null 2>&1 || {
  cat >&2 <<'MSG'
Not logged in. Authenticate once, then re-run this script:

  vercel login                      # interactive, opens a browser
  # or, for a headless VPS, create a token at
  # https://vercel.com/account/tokens and export it:
  export VERCEL_TOKEN=...
MSG
  exit 1
}

[ -f "$ENV_FILE" ] || {
  echo "No $ENV_FILE. Copy .env.vercel.example to .env.vercel and fill it in." >&2
  exit 1
}

grep -qE '^BACKEND_ORIGIN=https?://.+' "$ENV_FILE" || {
  echo "BACKEND_ORIGIN is missing from $ENV_FILE. Without it this deployment" >&2
  echo "would serve its own /api routes with no payment, media or mail credentials." >&2
  exit 1
}

say "Linking the project"
vercel link --yes

say "Pushing the environment"
# `vercel env add` refuses to overwrite, so each key is removed first. Failures
# on the remove are expected the first time and are not errors.
while IFS= read -r line; do
  case "$line" in ''|\#*) continue ;; esac
  key="${line%%=*}"; value="${line#*=}"
  [ -n "$value" ] || continue
  for target in production preview development; do
    vercel env rm "$key" "$target" --yes >/dev/null 2>&1 || true
    printf '%s' "$value" | vercel env add "$key" "$target" >/dev/null 2>&1 || true
  done
  echo "set $key"
done < "$ENV_FILE"

[ "$MODE" = "--env-only" ] && { say "Environment pushed; no deploy requested"; exit 0; }

say "Deploying"
if [ "$MODE" = "--preview" ]; then
  vercel deploy
else
  vercel deploy --prod
fi

cat <<'OUT'

Deployed. Two things are only correct once the domain is final:

  1. APP_URL and NEXT_PUBLIC_APP_URL must both equal the public origin of this
     deployment. Production preflight compares them and refuses a mismatch,
     and receipts, QR codes and payment callbacks are built from them.
     Set the same value on the VPS, then: systemctl restart uniquekitchen
  2. Register https://<that origin>/api/auth/google/callback as an authorised
     redirect URI in the Google Cloud console, and give Paystack the same origin
     for its webhook. Both land on Vercel and are forwarded to the VPS.
OUT
