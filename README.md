# Unique Kitchen

Production-oriented Nigerian commerce platform for **Home • Living • Fashion • More**.

## Included

- Next.js + React storefront with mobile-first catalogue, product pages, search, filtering and server-authoritative pricing.
- PostgreSQL commerce model with atomic `UK-DDMMYYYY-N` order numbers, stock reservation, promotions, delivery zones and audit/event ledgers.
- Guest checkout plus customer accounts, sessions, password recovery, email verification and optional Google OAuth/OIDC.
- dLocal Nigeria hosted payment flow with NIN collection, amount verification, signed webhook processing, reconciliation, refunds and idempotent payment attempts.
- Web/PDF receipt with QR verification and private order access controls.
- Pinata/IPFS media pipeline for public catalogue media and private kitchen-request uploads.
- Wishlist, verified-purchase reviews and staff moderation.
- Admin catalogue/inventory, order desk, kitchen requests, customers, commerce settings, reviews and system/notification health.
- Transactional email queue with retry/backoff and scheduled maintenance endpoints.
- SEO metadata, sitemap, robots, favicon/manifest, font loading, immutable asset caching and a conservative PWA shell.
- Security controls including server-side authorization, signed cookies, rate limits, CSP/security headers, payment invariants and private-media authorization.

## Development

Use **Node.js 22.12.0 or newer** and pnpm 10. Node 22.12 is the minimum supported by the current Vitest 5 toolchain; the database and maintenance scripts also use Node's `--env-file-if-exists` option.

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

The browser return URL never marks an order paid. A verified dLocal webhook or server-side reconciliation does. Provider amount is compared against the order total before state changes. Raw card data is never stored. Nigeria's NIN is passed to dLocal only for the payment request and is removed from stored provider payloads.
