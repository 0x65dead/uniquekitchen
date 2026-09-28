#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-$(cat "$ROOT/.releases/CURRENT_BUILD")}" 
DIST="$ROOT/.releases/$VERSION/.next"
test -d "$DIST" || { echo "Release not found: $DIST" >&2; exit 1; }
cd "$ROOT"
NEXT_DIST_DIR="$DIST" exec pnpm start
