#!/usr/bin/env bash
#
# Bring the backend up on the VPS, or roll a new release onto it.
#
# Idempotent: run it after every `git pull`. It builds into a pinned directory,
# installs the systemd units, starts the scheduler timers and refuses to call
# the deployment healthy until the server actually answers.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-3401}"
DIST="${NEXT_DIST_DIR:-.next-prod}"
cd "$ROOT"

say() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }

say "Dependencies"
pnpm install --frozen-lockfile

say "Build (NEXT_DIST_DIR=$DIST)"
# A fresh directory, because a half-replaced build is the one failure mode that
# looks like an application bug rather than a deployment one: the server serves
# HTML referencing chunk hashes that are no longer on disk.
rm -rf "$DIST"
NEXT_DIST_DIR="$DIST" NODE_ENV=production pnpm build

say "Database migrations"
pnpm db:migrate

say "systemd units"
install -m 644 deploy/systemd/uniquekitchen.service /etc/systemd/system/
for task in expire-orders reconcile-refunds send-emails; do
  install -m 644 "deploy/systemd/uniquekitchen-$task.service" /etc/systemd/system/
  install -m 644 "deploy/systemd/uniquekitchen-$task.timer" /etc/systemd/system/
done
systemctl daemon-reload

say "Restart backend"
systemctl enable --now uniquekitchen.service
systemctl restart uniquekitchen.service

say "Scheduler"
# Timers only make sense once CRON_SECRET exists; without it the endpoints
# answer 503 by design and the timer would log a failure every five minutes.
if grep -qE '^CRON_SECRET=.+' .env.local 2>/dev/null; then
  for task in expire-orders reconcile-refunds send-emails; do
    systemctl enable --now "uniquekitchen-$task.timer"
  done
  systemctl list-timers 'uniquekitchen-*' --no-pager || true
else
  echo "CRON_SECRET is not set in .env.local — timers left disabled."
  echo "Set it, then: systemctl enable --now uniquekitchen-{expire-orders,reconcile-refunds,send-emails}.timer"
fi

say "Health"
for attempt in $(seq 1 30); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:$PORT/api/health" || true)"
  if [ "$code" = "200" ]; then
    echo "backend healthy on 127.0.0.1:$PORT"
    curl -s "http://127.0.0.1:$PORT/api/health"; echo
    exit 0
  fi
  sleep 2
done

echo "backend did not become healthy on 127.0.0.1:$PORT (last status: ${code:-none})" >&2
journalctl -u uniquekitchen.service -n 30 --no-pager >&2 || true
exit 1
