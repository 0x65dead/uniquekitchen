# Environment configuration

Every variable this application reads, what it does, and — the part that
usually matters more — what happens when it is absent.

`.env.example` is the copy-paste starting point. This document is the
reference: it explains behaviour, not syntax.

---

## How configuration works here

**`src/lib/config.ts` is the only file in `src/` that reads `process.env`.**
This is enforced by ESLint, not by convention, and `npx eslint .` fails if a
second reader appears. The rule is switched off for `tests/**`, `scripts/**`
and `*.config.*`, which are not shipped to a browser.

The point is that there is exactly one place to look to answer "what does this
deployment need?", and exactly one place where a typo in a variable name can
hide. `inspectConfig()` at the bottom of that file walks the required set and
reports what is missing; the setup notice in the UI renders its output.

Two variables — and only two — reach the browser:

| Variable | Why it is safe to expose |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | The site's own origin, already in the address bar. |
| `NEXT_PUBLIC_MEDIA_GATEWAY` | The gateway host, already in every image URL. |

Nothing else may be prefixed `NEXT_PUBLIC_`. A `NEXT_PUBLIC_` variable is
compiled into the JavaScript bundle and is readable by anyone who opens
DevTools — putting `PINATA_JWT` or `DLOCAL_SECRET_KEY` there would publish it.

---

## The three states

Most variables here are optional, and "optional" means something specific. A
subsystem is in exactly one of three states, and the UI says which:

1. **Configured** — credentials present, the feature works.
2. **Not configured** — credentials absent. The feature reports itself
   unavailable. Checkout still completes, the order is still created, its
   `UK-DDMMYYYY-N` number is still allocated. Nothing pretends to work.
3. **Misconfigured** — credentials present but wrong. This surfaces as a real
   error, because silently degrading would hide a broken deployment.

State 2 is a deliberate design choice, not an unfinished feature. A shop with
no SMTP credentials queues its email in the `notifications` table with status
`PENDING` and shows the operator an unsent queue; it does not log "email sent"
and drop the message. A shop with no dLocal credentials offers no online
payment method rather than a button that fails.

---

## Required

The application refuses to start in production without these four.

### `APP_URL`

Absolute public origin, no trailing slash. Used to build receipt QR targets,
email links, and the `callback_url` / `notification_url` handed to dLocal.

If it is wrong, payments still take money and then fail to confirm, because
dLocal cannot reach the webhook. In local development with a tunnel, set this
to the tunnel origin, not to `localhost`.

### `DATABASE_URL`

PostgreSQL connection string. The database is authoritative for every business
fact: users, products, orders, payments, inventory, addresses, promotions,
reviews, kitchen requests and their statuses. IPFS holds media only.

### `SESSION_SECRET` and `RECEIPT_TOKEN_SECRET`

Minimum 32 characters each, and they must differ. Generate each separately:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

`SESSION_SECRET` signs session cookies and the order-grant cookie that lets a
guest return to an order they placed. `RECEIPT_TOKEN_SECRET` derives the
verification token in every receipt QR code.

Rotating `RECEIPT_TOKEN_SECRET` does **not** invalidate receipts customers
already hold: tokens are derived but also stored per order, and verification
compares against the stored value. Rotating `SESSION_SECRET` signs everyone out
and voids outstanding guest order-grants.

The app rejects a production value that looks like a placeholder — the check is
in `requiredSecret()`.

---

## Full reference

Defaults apply when the variable is unset or empty.

### Application

| Variable | Default | Absent → |
| --- | --- | --- |
| `APP_URL` | — | **Required.** No QR codes, no payment callbacks. |
| `APP_NAME` | `Unique Kitchen` | Falls back to the default name. |
| `APP_TAGLINE` | `Home • Living • Fashion • More` | Falls back to the default. |
| `SUPPORT_EMAIL` | — | No contact line in the footer, on receipts or in emails. |
| `SUPPORT_PHONE` | — | Phone number omitted from footer and receipts. |

### Database

| Variable | Default | Absent → |
| --- | --- | --- |
| `DATABASE_URL` | — | **Required.** Catalogue renders empty states; no orders possible. |
| `DATABASE_POOL_MAX` | `10` | 10 connections. Raise only with the server's `max_connections` in view. |
| `DATABASE_SSL` | — | No TLS. Set to `require` for Neon, Supabase, RDS and similar. |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | `true` | Certificates verified. Set `false` only for a self-signed cert you control. |

### Commerce

| Variable | Default | Absent → |
| --- | --- | --- |
| `TAX_PERCENT` | `0` | **No tax is applied.** Deliberate — see below. |
| `TAX_LABEL` | `VAT` | Line labelled "VAT" when tax is on. |
| `TAX_INCLUSIVE` | `true` | Listed prices are treated as tax-inclusive. |
| `UNPAID_ORDER_TTL_HOURS` | `24` | Unpaid orders expire after 24h and release stock. |
| `BANK_TRANSFER_TTL_HOURS` | `72` | Transfer instructions stay valid 72h. |
| `CART_TTL_DAYS` | `30` | Guest carts kept 30 days. |

Tax defaults to zero on purpose. Nigerian VAT is 7.5% at the time of writing,
but whether a given merchant must charge it, on which lines, and from what
turnover threshold, is a legal question about that business. The application
will not assume a rate on the operator's behalf. Set `TAX_PERCENT=7.5` when
the merchant's accountant confirms it applies.

With `TAX_INCLUSIVE=true` (the default) the tax component is shown as already
contained in the listed price, and `taxKobo` on an order stays `0` — which is
why the PDF receipt omits the tax row entirely rather than printing "NGN 0".

### Email

Transactional email over plain SMTP. Nothing is tied to a vendor.

| Variable | Default | Absent → |
| --- | --- | --- |
| `SMTP_HOST` | — | **Email not configured.** Messages queue `PENDING`, unsent. |
| `SMTP_PORT` | `587` | STARTTLS submission port. |
| `SMTP_SECURE` | `false` | STARTTLS. Set `true` for implicit TLS on port 465. |
| `SMTP_USER` | — | Unauthenticated SMTP. |
| `SMTP_PASSWORD` | — | Unauthenticated SMTP. |
| `EMAIL_FROM` | — | **Required with `SMTP_HOST`.** Email counts as unconfigured without it and the queue holds. |
| `EMAIL_REPLY_TO` | — | Replies go to `EMAIL_FROM`. |

`SMTP_HOST` and `EMAIL_FROM` are both switches: `emailConfig().configured` is
false unless both are set, and the admin sees the unsent queue. `EMAIL_FROM` is
not cosmetic — it is the domain SPF and DKIM are checked against, so a default
would mean sending under a domain the business does not own. Every message
would be rejected or filed as spam while the queue drained and each row read
SENT. Holding the queue makes that visible instead.

Nothing is sent from a request path. `queueOrderEmail()` writes a `PENDING` row
inside the transaction that owes the message, so the message shares the fate of
the order or payment that caused it. Two things drain that queue:

- an `after()` hook on the request that queued it, which runs once the response
  has been flushed. Fast, and unreliable by nature — it dies with its
  invocation and reports to nobody;
- `npm run task:send-emails`, or `POST /api/tasks/send-emails`, which is the
  actual guarantee. **Without one of these on a schedule, a message the
  `after()` hook drops is never retried.** See Scheduled tasks below.

#### Retries, and when they stop

A send that fails is retried with an exponential backoff — 5, 10, 20, 40, 80,
then 160 minutes — and after six attempts it is left alone. The cap is not
tidiness. The drain claims the oldest rows first, so a message that can never
be delivered is always the oldest one, and without a cap enough of them fill
every claim window and today's order confirmations never go out while the
scheduler reports itself healthy. `tests/integration/notifications.test.ts`
holds that case.

A row that has used its attempts stays `FAILED` with the relay's own rejection
in `error`. Nothing will pick it up again, so it needs a person:

```sql
SELECT template, recipient, attempts, error, created_at
  FROM notifications WHERE status = 'FAILED' AND attempts >= 6
  ORDER BY created_at;
```

To put one back in the queue once the cause is fixed, clear the counter with
`UPDATE notifications SET attempts = 0, next_attempt_at = NULL WHERE id = ...`.
That is also how a row stranded in `SENDING` by a drain that was killed
mid-flight is recovered — deliberately manual, because the process died without
knowing whether the relay had already accepted the message, and re-sending
automatically would mean sending some customers two copies of the same receipt.

Ten templates exist (`src/lib/email.ts`). **Five are wired to a trigger:**

| Template | Sent from |
| --- | --- |
| `order.created` | `createOrder()`, in the checkout transaction |
| `payment.succeeded` | `applyToOrder()`, on the transition to `PAID` |
| `payment.failed` | `applyToOrder()`, on the transition to `FAILED` |
| `payment.awaiting_transfer` | `applyToOrder()`, on the transition to `AWAITING_TRANSFER` |
| `order.cancelled` | `expireStalePayments()`, when a payment window elapses |

**Five render correctly but have no trigger site yet** — `order.confirmed`,
`order.shipped`, `order.out_for_delivery`, `order.delivered` and
`order.refunded`. Nothing in the product moves an order through those
fulfilment states or issues a refund, so there is no event to hang them on
until the admin dashboard exists. They are built, tested, and deliberately not
claimed as working features.

The payment transitions are idempotent by construction: `applyToOrder()`
returns early when the order is already in the target state, so dLocal's
notification retries cannot queue a second copy of the same message.

### Media — Pinata / IPFS

| Variable | Default | Absent → |
| --- | --- | --- |
| `PINATA_JWT` | — | **Media upload unavailable.** Existing CIDs still render. |
| `PINATA_GATEWAY` | — | Public media URLs cannot be built. |
| `NEXT_PUBLIC_MEDIA_GATEWAY` | — | Same host, for client-side URL building. |
| `MEDIA_MAX_UPLOAD_BYTES` | `26214400` (25 MB) | Larger uploads rejected. |
| `MEDIA_SIGNING_SECRET` | falls back to `SESSION_SECRET` | Signs private-media URLs. |

**`PINATA_JWT` is server-only.** It must never appear in a `NEXT_PUBLIC_`
variable, in client code, or in a browser network request. Uploads go through
this application's own authenticated API route, which validates MIME type,
extension and size before forwarding. A JWT in the browser is a JWT anyone can
use to pin anything to the merchant's account and bill them for it.

Public IPFS holds product imagery, galleries, category art and banners. Private
IPFS holds customer kitchen photographs and private documents. Business data
never goes to IPFS — the database stores the CID plus metadata (media id, CID,
filename, MIME type, size, visibility, entity type and id, timestamp, alt text,
sort order, status).

### Payments — choosing a provider

Two payment providers are supported, and they are never mixed: **dLocal payins**
(`DLOCAL_*`, below) and **dLocal Go** (`DLOCAL_GO_*`, further down). Separate
products, separate hosts, separate credentials, separate notification
signatures.

| Variable | Default | Absent → |
| --- | --- | --- |
| `PAYMENT_PROVIDER` | inferred | The provider is inferred from the credentials present, and the admin panel asks you to name it. Both products configured with no choice named → **payments unavailable**. |

Valid values are `dlocal` and `dlocal_go`. The variable is read first and is
final: when the named provider's credentials are incomplete, online payment
reports itself unavailable and **nothing falls back to the other provider**. A
fallback would either fail authentication or charge a customer through a
provider the operator never chose and cannot reconcile.

Inference, when the variable is unset, is only from an unambiguous signal:
credentials present for exactly one of the two products. What it infers is
*which product you were configuring*, not whether it is usable — a
`DLOCAL_GO_API_KEY` with no secret key selects Go and then reports Go as
misconfigured, naming the missing variable, rather than silently becoming a
payins deployment.

Admin → **System health** states the selected provider, its environment, how it
was chosen, and whether its credentials are complete. Production preflight
treats an unnamed provider as an error, so a live deployment says out loud which
company it is taking money through.

### Payments — dLocal payins

Every name below is verified against dLocal's current documentation, with the
source for each claim recorded in [`DLOCAL-VERIFIED.md`](./DLOCAL-VERIFIED.md).
None is guessed.

| Variable | Default | Absent → |
| --- | --- | --- |
| `DLOCAL_X_LOGIN` | — | **Payments not configured.** No online method at checkout. |
| `DLOCAL_TRANS_KEY` | — | As above. |
| `DLOCAL_SECRET_KEY` | — | As above. |
| `DLOCAL_ENVIRONMENT` | `sandbox` | Sandbox host. **No real money settles.** |

All three credentials come from the Merchant Dashboard under
*Settings → Integration*, and all three are server-only. dLocal signs in both
directions with the secret key, so a leaked `DLOCAL_SECRET_KEY` would let an
attacker forge API requests *and* forge the webhooks that mark orders paid.
It is never sent as a header and never logged.

The API host is derived from `DLOCAL_ENVIRONMENT`, never configured separately:

| Value | Host |
| --- | --- |
| `sandbox` | `https://sandbox.dlocal.com` |
| `production` | `https://api.dlocal.com` |

Credentials are environment-paired — sandbox keys fail against the production
host — so a separate base-URL setting would only create a way to point live
credentials at the sandbox and wonder why nothing settles.

`inspectConfig()` raises an **error**, not a warning, if `NODE_ENV=production`
while `DLOCAL_ENVIRONMENT=sandbox`. That combination takes real customers
through a checkout that will never settle.

### Payments — dLocal Go

Selected with `PAYMENT_PROVIDER=dlocal_go`. Every field, endpoint, status and
error code this integration relies on is recorded in
[`DLOCAL-GO-VERIFIED.md`](./DLOCAL-GO-VERIFIED.md) alongside the sandbox
responses it was verified against; [`DLOCAL-GO.md`](./DLOCAL-GO.md) is the
operator guide — setup, end-to-end verification, recovery and limitations.

| Variable | Default | Absent → |
| --- | --- | --- |
| `DLOCAL_GO_API_KEY` | — | **Go not configured.** No online method at checkout. |
| `DLOCAL_GO_SECRET_KEY` | — | As above. |
| `DLOCAL_GO_ENVIRONMENT` | `sandbox`, or `production` when `NODE_ENV=production` | Sandbox host. **No real money settles.** |
| `DLOCAL_GO_CHECKOUT_HOSTS` | — | Only `dlocalgo.com` and its subdomains are accepted as redirect targets. |

Both credentials come from the dLocal Go dashboard and both are server-only.
Authentication is a single header, `Authorization: Bearer KEY:SECRET`, and the
secret key is also the HMAC key for inbound notification signatures — so a leak
would let an attacker both call the API as the merchant and forge the
notifications that mark orders paid.

The API host is derived from `DLOCAL_GO_ENVIRONMENT`:

| Value | Host |
| --- | --- |
| `sandbox` | `https://api-sbx.dlocalgo.com` |
| `production` | `https://api.dlocalgo.com` |

`DLOCAL_GO_CHECKOUT_HOSTS` extends, and cannot replace, the set of hosts a
provider-returned `redirect_url` may point at. `dlocalgo.com` and its
subdomains are always accepted — that is the registrable domain of both API
hosts and of the verified sandbox checkout host,
`checkout-sbx.dlocalgo.com` — and a redirect anywhere else is dropped,
audited, and never followed. The check is at the registrable-domain level
because the supplied documentation does not name the checkout host, and pinning
the one subdomain we have observed would strand a customer with a real payment
the day dLocal moves it.

Two limitations are deliberate and documented rather than worked around:

- **No lookup by merchant `order_id`.** payins can recover a creation whose
  response was lost with `GET /orders/{order_id}`; Go documents no equivalent.
  A Go creation of unknown outcome is therefore marked, never re-sent
  automatically, excluded from the expiry sweep, and reconciled by an operator
  with `npm run task:reconcile-go-payment -- DP-…`. See
  [`DLOCAL-GO.md`](./DLOCAL-GO.md) §4.
- **No refunds.** No Go refund endpoint appears in any documentation held here,
  so a refund attempt on a Go payment is refused with an admin-facing message
  instead of being sent to the payins refund API, which could not accept a Go
  payment id. payins refunds are unaffected. See
  [`DLOCAL-GO.md`](./DLOCAL-GO.md) §5.

There is **no bank account to configure**. Transfer account numbers are issued
by dLocal per transaction and stored on the payment row. None is ever
hard-coded. The webhook URL is sent per-payment as `notification_url`, built
from `APP_URL`, so there is nothing to set for that either — but it must be
publicly reachable, or payments will take money and never confirm.

### Scheduled tasks

| Variable | Default | Absent → |
| --- | --- | --- |
| `CRON_SECRET` | — | `POST /api/tasks/expire-orders` and `POST /api/tasks/send-emails` both return 503. |

Three scheduled tasks exist:

| Task | Shell | HTTP | What breaks without it |
| --- | --- | --- | --- |
| Expiry sweep | `npm run task:expire-orders` | `POST /api/tasks/expire-orders` | Reserved stock is never released; the shop gradually reports itself out of stock. |
| Refund reconciliation | `npm run task:reconcile-refunds` | `POST /api/tasks/reconcile-refunds` | Provider-side refund outcomes can remain unresolved until the next manual check. |
| Email drain | `npm run task:send-emails` | `POST /api/tasks/send-emails` | Any message the post-response hook drops is never retried. |

The expiry sweep cancels orders and releases reserved stock, so an unprotected
copy of it is a button a stranger can press to empty the shop's order book. The
drain is not destructive, but an open one is still an unauthenticated way to
make the server dial out and burn a mail quota. Both routes stay closed unless
`CRON_SECRET` is set, and both bearer comparisons are length-constant.

Self-hosted deployments should prefer system cron and leave `CRON_SECRET`
unset. Set it only for platform schedulers that can issue an HTTP request but
not run a shell.

---

## Verifying a deployment

```bash
npm run typecheck     # tsc --noEmit
npm run lint          # eslint .
npm test              # unit tests
npm run test:integration   # needs a live PostgreSQL
npm run build         # production build
npm run e2e           # build + Playwright, into .next-e2e
npm run verify        # typecheck + lint + test + build
```

`npm run e2e` builds into `.next-e2e` via `NEXT_DIST_DIR` so it cannot clobber
a server running from `.next`. If you need a verification build while a server
is up, do the same: `NEXT_DIST_DIR=.next-verify next build`.

At runtime, the setup notice renders `inspectConfig()` — missing required
variables as errors, unconfigured optional subsystems as warnings.

---

## Never do these

- Never commit a filled-in `.env`. Copy `.env.example` to `.env.local`.
- Never put a secret behind `NEXT_PUBLIC_`. It ships to the browser.
- Never log `DLOCAL_SECRET_KEY`, `PINATA_JWT`, `SESSION_SECRET`,
  `RECEIPT_TOKEN_SECRET`, `SMTP_PASSWORD`, card data or passwords.
- Never reuse one secret for two purposes. Generate each separately.
- Never run production against `DLOCAL_ENVIRONMENT=sandbox`.


## Production launch attestations

Production is intentionally fail-closed. In addition to credentials, the operator must record these environment attestations **only after performing the real-world check**:

| Variable | Record after |
| --- | --- |
| `LEGAL_POLICIES_APPROVED=true` | The merchant has supplied and approved Terms, Privacy, Returns, Delivery and Kitchen policies. |
| `TAX_TREATMENT_CONFIRMED=true` | The merchant/accountant has confirmed the applicable tax treatment and the configured rate/inclusive model. |
| `BACKUP_RESTORE_VERIFIED_AT=...` | A real production PostgreSQL backup has been restored into an isolated database and verified. |
| `PAYMENT_SANDBOX_VERIFIED_AT=...` | A real dLocal sandbox payment was created, completed and its webhook reconciled the order. |
| `PAYMENT_PRODUCTION_VERIFIED_AT=...` | A controlled low-value production payment was completed and its webhook reconciled the order. |
| `EMAIL_DELIVERY_VERIFIED_AT=...` | A real transactional email reached a monitored external inbox and was checked for sender/authentication. |
| `MEDIA_UPLOAD_VERIFIED_AT=...` | A real Pinata upload was created and retrieved through the configured gateway. |

These values are attestations, not simulated health checks. Do not set them merely to make preflight green.
