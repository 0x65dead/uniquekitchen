# Unique Kitchen production readiness

This repository now contains the production application paths for catalogue, checkout, dLocal payins, receipts, customer accounts, Google OAuth, password recovery, wishlist, reviews/moderation, kitchen media uploads, Pinata media, admin catalogue/inventory, kitchen requests, commerce settings, search telemetry, PWA shell, SEO metadata, and maintenance task endpoints.

## Mandatory before live launch

1. Keep Next.js and `eslint-config-next` on a currently supported patched maintenance release. The manifest and lockfiles currently specify `^15.5.27`; verify the resolved version with `pnpm list next eslint-config-next` before each production release and upgrade again when the official security advisories require it.
2. Provision PostgreSQL and run every migration in `db/migrations` in order.
3. Set real `APP_URL` and `NEXT_PUBLIC_APP_URL` to the same HTTPS origin.
4. Set strong unique `SESSION_SECRET`, `RECEIPT_TOKEN_SECRET`, and `MEDIA_SIGNING_SECRET`.
5. Set `DATABASE_SSL=require` for managed PostgreSQL and verify certificate policy.
6. Configure dLocal production credentials. Nigeria requires an 11-digit NIN for the payment request; the application sends it only to dLocal and does not persist it.
7. Configure Pinata JWT and a dedicated gateway. Public catalogue media uses public IPFS; customer kitchen media uses private IPFS and short-lived download links.
8. Configure SMTP, `EMAIL_FROM`, and `EMAIL_REPLY_TO` for a domain authorised by the sender's SPF/DKIM policy.
9. Configure Google OAuth only if Google sign-in is wanted. Redirect URI: `${APP_URL}/api/auth/google/callback`.
10. Run `pnpm preflight:production` and stop on any error.
11. Run migrations, seed only real catalogue/business data, then run `pnpm verify` on a machine with the locked dependencies installed.
12. Put the app behind TLS/reverse proxy, keep the Node process private, and expose only 80/443. Configure the trusted edge proxy to overwrite or append the real peer address to `X-Forwarded-For`; never expose the Node origin directly to untrusted clients. Rate limiting uses the nearest valid address in the forwarded chain, so proxy topology must be configured deliberately (especially when multiple proxies/CDNs are chained).
13. Schedule expiry, refund reconciliation and email-drain jobs. On Vercel, `vercel.json` registers expiry/email every 5 minutes and refund reconciliation every 10 minutes; Vercel Cron invokes `GET`, and these routes keep the same bearer-secret authorization on both `GET` and `POST`. Set a high-entropy `CRON_SECRET` in the Vercel Production environment. **This sub-daily cadence requires a Vercel plan that supports frequent Cron Jobs (Pro/Enterprise); Hobby supports daily schedules only.** If the project is on Hobby, use a separately secured external scheduler or change the cron schedule to daily and accept that unpaid-order expiry, mail delivery and refund reconciliation will be delayed. Do not run `next build` in the directory of the active `next start` process; build atomically into a release directory.
14. Test dLocal sandbox first, then a real low-value production payment before public launch. Verify webhook delivery from outside the VPS.
15. Upload real product photography and configure category/banner media. The code deliberately does not fabricate product photos.
16. Replace the legal checklist pages with the merchant's approved Nigerian terms, privacy notice, returns/refunds, shipping/installation and custom-kitchen terms.

## Engineering completion status

The application-side kitchen enquiry workflow and the staff administration surfaces are implemented. Kitchen requests support server-side validation, atomic references, duplicate-submit protection, staff workflow transitions, quotes, internal notes and audit events. The admin surface also covers catalogue/inventory, reviews, customers, promotions and delivery zones.

The remaining launch blockers are deployment/business inputs, not missing application routes: approved legal/policy copy, real catalogue/media, production dLocal/Pinata/SMTP credentials, tax position, backups/restore verification, and real sandbox/production payment and email round-trips.

## Scheduled tasks

- `/api/tasks/expire-orders`
- `/api/tasks/reconcile-refunds`
- `/api/tasks/send-emails`

When using HTTP scheduling, send `Authorization: Bearer $CRON_SECRET`. The secret must be at least 32 characters.

## Payment invariant

A browser return never marks an order paid. The dLocal webhook/status reconciliation does. Provider amount is compared with the order total before any payment transition. Payment and fulfilment state remain separate.
