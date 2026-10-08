# Unique Kitchen production readiness

This repository now contains the production application paths for catalogue, checkout, dLocal payins, receipts, customer accounts, Google OAuth, password recovery, wishlist, reviews/moderation, kitchen media uploads, Pinata media, admin catalogue/inventory, kitchen requests, commerce settings, search telemetry, PWA shell, SEO metadata, and maintenance task endpoints.

## Mandatory before live launch

1. Install the currently supported patched Next.js maintenance release before the live build. The supplied lockfile currently resolves Next.js 15.5.25; at the time of this audit the official Next.js security guidance requires upgrading to 15.5.26 or later, so do this on a networked build host and commit the refreshed lockfile.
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
12. Put the app behind TLS/reverse proxy, keep the Node process private, and expose only 80/443.
13. Schedule expiry, refund reconciliation and email-drain jobs at least every 5 minutes (hourly is acceptable for lower-volume shops). Do not run `next build` in the directory of the active `next start` process; build atomically into a release directory.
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
