#!/usr/bin/env bash
#
# Build and serve a production build, and refuse to hand back a server that is
# lying about what it is serving.
#
# Three separate incidents in this project came from the same cause: a `next
# build` writing into a dist directory that a `next start` was already serving.
# The running server keeps its old manifest in memory, the chunks it names are
# gone from disk, every stylesheet 400s, and the page arrives unstyled and
# unhydrated. The symptom looks exactly like an application bug — forms stop
# reacting, assertions about visible text fail — and it cost two rounds of
# diagnosing regressions that did not exist.
#
# So this script does the whole sequence in one place and verifies the result
# before anything is allowed to test against it:
#
#   1. kill whatever holds the port, by explicit PID, and wait for it to go
#   2. confirm the port is actually free
#   3. build into the dist directory
#   4. restore tsconfig.json, which a fresh dist directory mutates
#   5. start the server and wait for it to answer
#   6. fetch a CSS asset the served HTML actually references, and require 200
#
# Step 6 is the one that matters. A page returning 200 proves nothing: all three
# incidents had a server happily returning 200 HTML full of dead asset URLs.
#
#   scripts/serve-prod.sh [port] [distDir]
#
set -euo pipefail

PORT="${1:-3301}"
DIST="${2:-.next-s1}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

say() { printf '[serve-prod] %s\n' "$1"; }

# ---- 1. stop whatever is there, by PID ------------------------------------
#
# Both halves are needed. `next start` is a parent that spawns the process which
# actually binds, so killing only what matches the command line leaves the
# listener alive — that happened, and the script then correctly refused to
# continue. The second loop asks the kernel who holds the port and kills that.
for pid in $(pgrep -f "next start -p ${PORT}" || true); do
  say "killing stale server pid ${pid}"
  kill -9 "$pid" 2>/dev/null || true
done
for pid in $(ss -ltnp "sport = :${PORT}" 2>/dev/null | grep -oP 'pid=\K[0-9]+' | sort -u); do
  say "killing port holder pid ${pid}"
  kill -9 "$pid" 2>/dev/null || true
done

# ---- 2. the port must actually be free ------------------------------------
for _ in $(seq 1 20); do
  if ss -ltn "sport = :${PORT}" 2>/dev/null | grep -q ":${PORT}"; then sleep 0.5; else break; fi
done
if ss -ltn "sport = :${PORT}" 2>/dev/null | grep -q ":${PORT}"; then
  say "port ${PORT} is still held by something this script did not start — refusing"
  ss -ltnp 2>/dev/null | grep ":${PORT}" || true
  exit 1
fi
say "port ${PORT} free"

# ---- 3. build -------------------------------------------------------------
say "building into ${DIST}"
cp tsconfig.json /tmp/tsconfig.serve-prod.bak
if ! NEXT_DIST_DIR="$DIST" npx next build > /tmp/serve-prod-build.log 2>&1; then
  cp /tmp/tsconfig.serve-prod.bak tsconfig.json
  say "build failed — tail of /tmp/serve-prod-build.log:"
  tail -25 /tmp/serve-prod-build.log
  exit 1
fi

# ---- 4. a fresh dist dir makes Next append a types glob to tsconfig --------
cp /tmp/tsconfig.serve-prod.bak tsconfig.json
say "build ok, tsconfig.json restored"

# ---- 5. start -------------------------------------------------------------
NEXT_DIST_DIR="$DIST" nohup npx next start -p "$PORT" -H 0.0.0.0 > "/tmp/uk-${PORT}.log" 2>&1 &
for _ in $(seq 1 60); do
  if curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/" 2>/dev/null; then break; fi
  sleep 1
done
if ! curl -fsS -o /dev/null "http://127.0.0.1:${PORT}/" 2>/dev/null; then
  say "server never answered — tail of /tmp/uk-${PORT}.log:"
  tail -20 "/tmp/uk-${PORT}.log"
  exit 1
fi

# ---- 6. the assets the HTML names must exist ------------------------------
CSS="$(curl -fsS "http://127.0.0.1:${PORT}/shop" | grep -o '/_next/static/css/[a-f0-9]*\.css' | head -1 || true)"
if [ -z "$CSS" ]; then
  say "served HTML references no stylesheet at all — refusing"
  exit 1
fi
CODE="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:${PORT}${CSS}")"
if [ "$CODE" != "200" ]; then
  say "stylesheet ${CSS} returned ${CODE} — the server and the dist dir disagree. Refusing."
  exit 1
fi

say "ready: http://127.0.0.1:${PORT}  (asset check ${CSS} -> 200)"
