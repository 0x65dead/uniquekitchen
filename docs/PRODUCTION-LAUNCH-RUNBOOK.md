# Production launch runbook

This is the final operational gate for Unique Kitchen. The application is fail-closed in production until the external checks below are actually completed.

## 1. Build and deploy

1. Provision Node 22 and pnpm 10.
2. Provision PostgreSQL 16+ with TLS.
3. Set `DATABASE_SSL=require`.
4. Install with `pnpm install --frozen-lockfile`.
5. Run `pnpm db:migrate`.
6. Run `pnpm preflight:production`.
7. Run `pnpm build`.
8. Start the immutable release with `pnpm start`.

Do not run `next build` over the directory used by a live `next start`; use the release scripts or `NEXT_DIST_DIR`.

## 2. Secrets

Generate independent values for:

- `SESSION_SECRET`
- `RECEIPT_TOKEN_SECRET`
- `MEDIA_SIGNING_SECRET`
- `CRON_SECRET`

Never put any of them in Git, browser variables, Docker images, or logs.

## 3. PostgreSQL backup and restore

Create a custom-format backup:

`BACKUP_DIR=/secure/backups ./deploy/backup-postgres.sh`

Restore into an isolated database, never production:

`RESTORE_DATABASE_URL=postgresql://... BACKUP_FILE=/secure/backups/uniquekitchen-....dump ./deploy/verify-postgres-restore.sh`

Record the successful UTC timestamp as `BACKUP_RESTORE_VERIFIED_AT`.

The backup file must also be copied to storage independent of the application server. A backup that lives only on the same disk as PostgreSQL is not a disaster-recovery backup.

## 4. dLocal

### Sandbox

Configure sandbox credentials and complete a real checkout:

1. Create order.
2. Create dLocal payment.
3. Complete the payment in dLocal sandbox.
4. Receive the signed webhook.
5. Confirm the payment event is persisted exactly once.
6. Confirm stock changes from reserved to sold.
7. Confirm the payment email is queued.

Record `PAYMENT_SANDBOX_VERIFIED_AT`.

### Production

Switch to production credentials and perform one controlled low-value real payment.

Verify:

- dLocal accepts the request.
- Customer completes payment.
- public webhook reaches this deployment.
- HMAC verification succeeds.
- order becomes paid once.
- duplicate webhook is idempotent.
- receipt is accessible.
- stock is committed once.
- payment email is queued once.

Record `PAYMENT_PRODUCTION_VERIFIED_AT`.

## 5. Email

Configure SMTP and a verified `EMAIL_FROM` domain.

Verify:

- SPF passes.
- DKIM passes.
- DMARC policy is present.
- TLS works.
- order-created email arrives.
- payment-success email arrives.
- links point to the production origin.
- failed messages remain retryable.

Record `EMAIL_DELIVERY_VERIFIED_AT`.

## 6. Pinata

Configure:

- `PINATA_JWT`
- `PINATA_GATEWAY`
- `NEXT_PUBLIC_MEDIA_GATEWAY`

Upload a real product image and a private kitchen image.

Verify:

- public product media renders through the dedicated gateway.
- private media cannot be fetched without the application authorization check.
- expired private signatures fail.
- the Pinata JWT never appears in browser requests.

Record `MEDIA_UPLOAD_VERIFIED_AT`.

## 7. Commerce and legal

Before production:

- replace the policy placeholders with merchant-approved Terms, Privacy, Returns, Delivery and Kitchen-design terms;
- confirm the merchant's VAT/tax treatment and set `TAX_PERCENT` / `TAX_INCLUSIVE`;
- load real catalogue prices, variants, stock and media;
- configure delivery zones so every sellable state has exactly one active fallback zone;
- configure promotions deliberately.

Then set:

`LEGAL_POLICIES_APPROVED=true`

`TAX_TREATMENT_CONFIRMED=true`

## 8. Scheduled operations

Run:

- expiry sweep every 5 minutes;
- email drain every 5 minutes;
- refund reconciliation every 10 minutes;
- PostgreSQL backup daily;
- restore verification on a regular disaster-recovery cadence.

For Vercel, `vercel.json` defines the expiry sweep every 5 minutes, email drain every 5 minutes and refund reconciliation every 10 minutes. Vercel Cron invokes the routes with `GET`; the handlers also retain `POST` for external schedulers. Both methods require:

`Authorization: Bearer <CRON_SECRET>`

Set a random `CRON_SECRET` of at least 32 characters in Vercel's **Production** Environment Variables. Never commit the value.

**Plan gate:** the configured 5–10 minute cadence requires Vercel Pro or Enterprise. Vercel Hobby supports daily cron schedules only; use an external scheduler or explicitly change the cadence before deploying from a Hobby project. Vercel Cron Jobs run on production deployments, not preview deployments. The endpoints return 503 when scheduling is not configured.

## 9. Smoke test after deployment

Check:

- `GET /api/health` → 200;
- homepage;
- catalogue;
- product page;
- add to cart;
- checkout quote;
- order creation;
- payment;
- order tracking;
- receipt verification;
- kitchen enquiry;
- admin login;
- admin order transition;
- admin kitchen quote/status;
- media upload;
- email delivery.

Only after these checks should the production readiness attestations be recorded.
