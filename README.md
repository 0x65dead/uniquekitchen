# Unique Kitchen

Production-oriented Nigerian commerce platform for **Home • Living • Fashion • More**.

## Included

- Next.js + React storefront with mobile-first catalogue, product pages, search, filtering and server-authoritative pricing.
- PostgreSQL commerce model with atomic `UK-DDMMYYYY-N` order numbers, stock reservation, promotions, delivery zones and audit/event ledgers.
- Guest checkout plus customer accounts, sessions, password recovery, email verification and optional Google OAuth/OIDC.
- Nigeria hosted payment flow through dLocal payins or dLocal Go — selected explicitly with `PAYMENT_PROVIDER` — with NIN collection, amount verification, signed webhook processing, reconciliation and idempotent payment attempts. Refunds are supported for payins; see `docs/DLOCAL-GO.md` for the Go limitation.
- Web/PDF receipt with QR verification and private order access controls.
- Pinata/IPFS media pipeline for public catalogue media and private kitchen-request uploads.
- Wishlist, verified-purchase reviews and staff moderation.
- Admin catalogue/inventory, order desk, kitchen requests, customers, commerce settings, reviews and system/notification health.
- Transactional email queue with retry/backoff and scheduled maintenance endpoints.
- SEO metadata, sitemap, robots, favicon/manifest, font loading, immutable asset caching and a conservative PWA shell.
- Security controls including server-side authorization, signed cookies, rate limits, CSP/security headers, payment invariants and private-media authorization.

## Native Android app

A native Kotlin + Jetpack Compose client lives in `app-android/`. It talks to
this same server over `/api/mobile/v1` — thin JSON adapters over the same
`src/server/*` functions the web server actions call, so no pricing, stock,
promotion, delivery or order rule is expressed twice.

```bash
cd app-android
export ANDROID_HOME=/opt/android-sdk
./gradlew testDebugUnitTest lint assembleDebug --max-workers=2
```

- `docs/native-android/IMPLEMENTATION_PLAN.md` — the module map and the
  server-to-client mapping, written before the code.
- `docs/native-android/BUILDING.md` — toolchain, and the two things about this
  build environment that look like project faults and are not.
- `docs/native-android/RESULTS.md` — what was run, what passed, and what could
  not be run without a device.
- `BACKEND_GAP.md` — capabilities the app's spec asks for that this backend
  does not have, each with the contract that would close it. Nothing in those
  gaps is faked in the app: `GET /api/mobile/v1/config` reports the capability
  as false and the control is omitted.

The legacy Capacitor shell in `android/` is still present and is **not** retired
by this work; see `RESULTS.md` for the acceptance criteria that gate that.

## Development

```bash
cp .env.example .env.local
pnpm install --frozen-lockfile
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Use one package manager consistently. The repository's authoritative lockfile is `pnpm-lock.yaml`.

## Verification

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm preflight:production
```

The inspection environment used for this release did not have `node_modules` and could not reach the npm registry, so a full dependency-backed build/test run must be performed on the deployment/VPS after installing the locked dependencies.

## Production gates

Read `docs/PRODUCTION-READINESS.md` before launch. Real production still requires merchant-owned configuration and content: HTTPS/domain, PostgreSQL, dLocal production credentials, Pinata credentials/gateway, SMTP/DKIM, optional Google OAuth credentials, real product photography/catalogue, delivery policy, and legally approved business policies.

### Maintenance

- `/api/tasks/expire-orders`
- `/api/tasks/reconcile-refunds`
- `/api/tasks/send-emails`

Protect HTTP task endpoints with `CRON_SECRET` and schedule them regularly. See `deploy/cron.example`.

### Payment safety

The browser return URL never marks an order paid. A verified provider webhook or server-side reconciliation does, and for dLocal Go the webhook only names a payment — the authenticated `GET /v1/payments/{id}` is what is believed. Provider amount, currency, provider payment id and merchant order id are all checked against the reservation before state changes. Raw card data is never stored. Nigeria's NIN is passed to the provider only for the payment request and is removed from stored provider payloads.
