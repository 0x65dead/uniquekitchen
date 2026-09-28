#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="${1:-$(date -u +%Y%m%d%H%M%S)}"
DIST="$ROOT/.releases/$VERSION/.next"
mkdir -p "$ROOT/.releases/$VERSION"
cd "$ROOT"
rm -rf "$DIST"
NEXT_DIST_DIR="$DIST" pnpm build
printf '%s\n' "$VERSION" > "$ROOT/.releases/CURRENT_BUILD"
echo "Built release $VERSION at $DIST"
echo "Start it with: NEXT_DIST_DIR=$DIST pnpm start"
