#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Build the two cPanel deployment ZIPs: frontend and backend.
#
#   BACKEND_ORIGIN=https://api.uniquekitchen.ng ./deploy/cpanel/build-cpanel.sh
#   ./deploy/cpanel/build-cpanel.sh https://api.uniquekitchen.ng
#
# BACKEND_ORIGIN is the public origin of the BACKEND app (the api subdomain).
# It is compiled into the frontend at build time — Next.js writes rewrites()
# into routes-manifest.json during `next build` — so this script refuses to
# build a frontend without it. Baking in the wrong value, or none, produces
# a frontend that answers /api/* itself with no payment credentials, no
# Pinata JWT and no mail transport behind it. See docs/DEPLOYMENT-SPLIT.md.
#
# Output (gitignored, see .gitignore):
#   dist-cpanel/frontend/                  unpacked frontend app
#   dist-cpanel/backend/                   unpacked backend app
#   dist-cpanel/uniquekitchen-frontend.zip
#   dist-cpanel/uniquekitchen-backend.zip
#
# Each package is a Next.js standalone build (UK_STANDALONE=1): server.js at
# the root, a pruned node_modules beside it, public/ and .next/static copied
# in per the Next.js standalone documentation. A package needs nothing but
# Node.js 20+ on the host — no npm install step. The backend package also
# carries db/ (migrations), scripts/ (migrate + the four task scripts) and
# src/ — the task scripts import from ../src and run it directly with
# Node's type stripping, exactly as they do in a checkout, resolving `pg`
# and the app's other dependencies from the standalone node_modules at the
# package root.
#
# Both builds finish BEFORE anything is assembled into dist-cpanel/: the
# repo tsconfig globs **/*.ts, so a half-assembled package sitting in the
# tree would be type-checked by the next build. (dist-cpanel is also in
# tsconfig's exclude and in .gitignore; the ordering is belt and braces.)
#
# Each build uses its own NEXT_DIST_DIR (.next-cpanel-backend /
# .next-cpanel-frontend, both matched by the .next-*/ rule in .gitignore) so
# the two builds cannot clobber each other or a running server's .next.
# ---------------------------------------------------------------------------
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

BACKEND_ORIGIN="${1:-${BACKEND_ORIGIN:-}}"
if [ -z "$BACKEND_ORIGIN" ]; then
  echo "ERROR: BACKEND_ORIGIN is not set." >&2
  echo "It is baked into the frontend at build time. Re-run as:" >&2
  echo "  BACKEND_ORIGIN=https://api.uniquekitchen.ng ./deploy/cpanel/build-cpanel.sh" >&2
  exit 1
fi
# Normalise the same way next.config.ts does: origin only, no path.
BACKEND_ORIGIN="$(node -e 'const u=new URL(process.argv[1].includes("://")?process.argv[1]:"https://"+process.argv[1]);process.stdout.write(u.protocol+"//"+u.host)' "$BACKEND_ORIGIN")"

OUT="$ROOT/dist-cpanel"
rm -rf "$OUT"
mkdir -p "$OUT/frontend" "$OUT/backend"

# Assemble one standalone build into a package directory.
#   $1 = package dir, $2 = dist dir used for the build
# The standalone output nests its server files under a folder named after
# the dist dir (here .next-cpanel-*), and server.js looks for its static
# chunks in <that folder>/static — so the static copy must use the same
# name, not the default .next.
assemble() {
  local pkg="$1" dist="$2"
  local name="$(basename "$dist")"
  # The standalone output IS the app root: server.js, package.json,
  # node_modules/ and the dist-named folder (no static assets, no public/).
  cp -R "$dist/standalone/." "$pkg/"
  mkdir -p "$pkg/$name"
  cp -R "$dist/static" "$pkg/$name/static"
  # public/ is not traced into standalone output; copy it in whole.
  cp -R public "$pkg/public"
  test -f "$pkg/server.js" || { echo "ERROR: $pkg/server.js missing — standalone build failed?" >&2; exit 1; }
}

echo "== Building backend (no BACKEND_ORIGIN — it owns /api/*) =="
env -u BACKEND_ORIGIN UK_STANDALONE=1 NEXT_DIST_DIR=.next-cpanel-backend \
  node_modules/.bin/next build

echo "== Building frontend (BACKEND_ORIGIN=$BACKEND_ORIGIN) =="
BACKEND_ORIGIN="$BACKEND_ORIGIN" UK_STANDALONE=1 NEXT_DIST_DIR=.next-cpanel-frontend \
  node_modules/.bin/next build

echo "== Assembling packages =="
assemble "$OUT/backend" ".next-cpanel-backend"
# Migrations, the scripts that run them and the scheduled tasks, and the
# source tree those scripts execute. These are backend-only: the frontend
# never migrates and never runs a task.
cp -R db "$OUT/backend/db"
cp -R scripts "$OUT/backend/scripts"
cp -R src "$OUT/backend/src"
cp package.json "$OUT/backend/package.json"

assemble "$OUT/frontend" ".next-cpanel-frontend"
cp package.json "$OUT/frontend/package.json"

# Prove the split was baked in the right way round, using the check from
# docs/DEPLOYMENT-SPLIT.md: the frontend manifest forwards /api/* to the
# backend origin; the backend manifest forwards nothing.
node - "$ROOT/.next-cpanel-frontend/routes-manifest.json" "$BACKEND_ORIGIN" <<'EOF'
const fs = require('fs');
const [file, origin] = process.argv.slice(2);
const rewrites = JSON.parse(fs.readFileSync(file, 'utf8')).rewrites;
const hits = (rewrites.beforeFiles || []).filter(r => r.destination.startsWith(origin));
if (!hits.length) { console.error(`ERROR: frontend routes-manifest does not forward /api/* to ${origin}`); process.exit(1); }
console.log(`Frontend forwards /api/* -> ${origin} (verified in routes-manifest.json)`);
EOF
node - "$ROOT/.next-cpanel-backend/routes-manifest.json" <<'EOF'
const fs = require('fs');
const rewrites = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).rewrites;
const before = rewrites.beforeFiles || [];
if (before.length) { console.error('ERROR: backend routes-manifest forwards /api/* — BACKEND_ORIGIN leaked into the backend build'); process.exit(1); }
console.log('Backend forwards nothing (verified in routes-manifest.json)');
EOF

echo "== Zipping =="
(cd "$OUT" && zip -qr uniquekitchen-frontend.zip frontend && zip -qr uniquekitchen-backend.zip backend)
ls -lh "$OUT"/*.zip
echo "Done. Upload following docs/cpanel/INSTALL.md."
