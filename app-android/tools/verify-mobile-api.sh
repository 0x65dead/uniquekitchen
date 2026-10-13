#!/usr/bin/env bash
#
# Verifies every /api/mobile/v1 route against a running Next server.
#
# This is the verification loop for the mobile API half of the native app: the
# Kotlin client is only as correct as the contract it parses, and a route that
# answers 500 or hands back a different shape is cheaper to catch here than in
# a Compose screen.
#
# It asserts STATUS CODES, including the refusals — an unknown product must be
# 409 from the cart and 404 from the catalogue, a guest must get 401 from the
# address book, and somebody else's order must be 404 rather than 403. Those
# are the cases a happy-path smoke test misses and the ones that matter.
#
#   usage: tools/verify-mobile-api.sh [base-url]
#
set -uo pipefail

BASE="${1:-http://127.0.0.1:3177}/api/mobile/v1"
JAR="$(mktemp -t uk-cookies-XXXXXX)"
trap 'rm -f "$JAR"' EXIT

pass=0
fail=0

probe() { # name expected-status method path [json-body]
  local name="$1" expect="$2" method="$3" path="$4" data="${5:-}"
  local out code body
  if [ -n "$data" ]; then
    out=$(curl -sS -b "$JAR" -c "$JAR" -X "$method" -H 'content-type: application/json' \
      -d "$data" -w $'\n%{http_code}' --max-time 45 "$BASE$path" 2>&1)
  else
    out=$(curl -sS -b "$JAR" -c "$JAR" -X "$method" -w $'\n%{http_code}' \
      --max-time 45 "$BASE$path" 2>&1)
  fi
  code=$(printf '%s' "$out" | tail -1)
  body=$(printf '%s' "$out" | sed '$d')
  if [ "$code" = "$expect" ]; then
    pass=$((pass + 1))
    printf '  ok   %-3s %-28s %s\n' "$code" "$name" "$(printf '%s' "$body" | head -c 86)"
  else
    fail=$((fail + 1))
    printf '  FAIL %-3s (want %-3s) %-22s %s\n' "$code" "$expect" "$name" \
      "$(printf '%s' "$body" | head -c 180)"
  fi
}

ADDRESS='{"fullName":"Ada Obi","phone":"08031234567","street":"12 Marina Road","city":"Lagos","state":"Lagos","country":"NG"}'

echo "— catalogue —"
probe "GET /config"             200 GET /config
probe "GET /home"               200 GET /home
probe "GET /categories"         200 GET /categories
probe "GET /products"           200 GET "/products?perPage=3"
probe "GET /products?q"         200 GET "/products?q=pot&sort=price-asc"
probe "bad sort rejected"       400 GET "/products?sort=nonsense"
probe "GET /suggestions"        200 GET "/search/suggestions?q=po"
probe "GET /recommendations"    200 GET "/recommendations?page=1"
probe "unknown product 404"     404 GET "/products/no-such-product-xyz"

echo "— cart —"
probe "GET /cart"               200 GET /cart
probe "add: bad body"           400 POST /cart/items '{"quantity":1}'
probe "add: unknown product"    409 POST /cart/items \
  '{"productId":"00000000-0000-0000-0000-000000000000","variantId":null,"quantity":1}'

echo "— delivery & checkout —"
probe "GET /delivery/zones"     200 GET /delivery/zones
probe "POST /checkout/quote"    200 POST /checkout/quote '{"state":"Lagos"}'
probe "quote: bad state"        400 POST /checkout/quote '{"state":"Atlantis"}'
probe "order: empty cart"       409 POST /orders \
  "{\"contactName\":\"Ada Obi\",\"contactEmail\":\"ada@example.com\",\"contactPhone\":\"08031234567\",\"deliveryAddress\":$ADDRESS,\"saveAddress\":false,\"idempotencyKey\":\"verify-key-0001\"}"
probe "order: bad body"         400 POST /orders '{"contactName":"x"}'

echo "— session —"
probe "GET /me (guest)"         200 GET /me
probe "sign-in: wrong password" 401 POST /auth/sign-in \
  '{"email":"nobody@example.com","password":"wrongpassword"}'
probe "sign-in: bad body"       400 POST /auth/sign-in '{"email":"not-an-email"}'
probe "addresses need auth"     401 GET /addresses
probe "wishlist needs auth"     401 GET /wishlist
probe "reviews need auth"       401 POST /reviews \
  '{"productId":"00000000-0000-0000-0000-000000000000","rating":5}'
probe "orders need auth"        401 GET /orders
probe "POST /auth/sign-out"     200 POST /auth/sign-out

echo "— orders & payment —"
probe "bad order number 404"    404 GET "/orders/NOT-A-NUMBER"
probe "unowned order 404"       404 GET "/orders/UK-01102026-1"
probe "unowned pay 404"         404 POST "/orders/UK-01102026-1/payment" '{"nin":"12345678901"}'

echo "— kitchen —"
probe "enquiry: bad body"       400 POST /kitchen/enquiry '{"layout":"NOPE"}'

echo
printf 'passed: %s   failed: %s\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
