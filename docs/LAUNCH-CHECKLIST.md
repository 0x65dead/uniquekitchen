# Launch checklist

What must be true before Unique Kitchen takes a real customer's money.

Two kinds of item are listed here and they are not interchangeable:

- **Business inputs** — things only the owner can decide. No amount of
  engineering produces them, and inventing them would be worse than leaving
  them blank, because a customer would be relying on a promise nobody made.
- **Deployment steps** — operational work, done once, per environment.

Each item says who owns it. Nothing here is optional for a live shop.

---

## 1. Business inputs — owner

These block launch. The application deliberately ships with each of them
**empty** rather than filled with a plausible-sounding default.

### 1.1 Legal pages — Terms, Privacy, Returns, Delivery

**Status: not present. Deliberately.**

The footer carries no Terms, Privacy, Returns or Delivery links, and the routes
do not exist. These are legal documents the merchant must supply, most likely
with a lawyer: a page of invented policy is worse than no page, because a
customer would be reading terms nobody agreed to and the merchant would be
bound by text they never wrote.

Nigerian shops selling to consumers will also need to consider the Nigeria Data
Protection Act obligations for the personal data this application stores
(names, phone numbers, delivery addresses, kitchen photographs).

Supply the copy, and the pages can be added in an afternoon.

### 1.2 Delivery promises

**Status: no product carries a delivery window.**

The product schema supports `shippingInfo` per product and the accordion
renders it when present. Every product ships with it empty, because a delivery
window is a promise a customer can hold the business to — "Lagos in 2–4 working
days" is a commitment, not copy.

Decide per product or per category, then populate. A missing accordion reads as
"not stated"; a populated one reads as a commitment.

Delivery *zones and prices* are separate and are configured — see
`delivery_zones`, seeded with eight zones. Those are prices, not promises.

### 1.3 Returns window

**Status: no product carries a returns policy.**

Same reasoning. `returnInfo` exists per product and is empty everywhere.
Decide the window, the exclusions (made-to-measure and cut-to-length kitchen
components are the obvious ones), and who pays return shipping.

### 1.4 Warranty terms

**Status: no product carries a warranty.**

`warranty` exists per product and is empty. Appliance warranties are usually the
manufacturer's and must be quoted accurately, not estimated.

### 1.5 Promotional "was" prices

**Status: no product carries a compare-at price.**

`compare_at_kobo`, `discountPercent()` and the strike-through branch in the
`Price` component all exist and work. No product uses them, because a
strike-through "was" price the shop never actually charged is a false saving and
in many jurisdictions an illegal one. Populate when there is a real prior price.

### 1.6 Support contact

Set `SUPPORT_EMAIL` and `SUPPORT_PHONE`. Neither has a default: unset, the
footer, the receipt PDF, the transactional emails and the "could not verify"
page each omit the contact line rather than print an address nobody reads.
`inspectConfig()` raises a warning so the omission is visible in the admin
health panel rather than silent.

This replaced a fallback of `support@uniquekitchen.ng`, which was documented
here as a placeholder but shipped anyway — onto the one document a customer
keeps and returns to months later. A receipt cannot be corrected after the
fact, so there is no address on it unless the business supplied one.

### 1.7 Tax position

`TAX_PERCENT` defaults to `0` — no tax applied. Nigerian VAT is 7.5%, but
whether this merchant must charge it, on which lines, and above what turnover
threshold, is a question for their accountant. Confirm, then set
`TAX_PERCENT`, `TAX_LABEL` and `TAX_INCLUSIVE`.

### 1.8 Real product data

The seed catalogue (54 products, 61 categories, 27 variants) is development
sample data. Replace it with real products, real prices and real stock before
launch, or the shop will sell things it does not have.

---

## 2. Payment provider — owner + engineer

### 2.1 dLocal merchant account

Owner. Obtain `x-login`, `x-trans-key` and `secret key` from the Merchant
Dashboard under *Settings → Integration*. Set them as `DLOCAL_X_LOGIN`,
`DLOCAL_TRANS_KEY`, `DLOCAL_SECRET_KEY`.

### 2.2 IP allow-listing

**Easy to miss, and it presents as a credential error.**

dLocal can require the calling server's IP to be allow-listed in the dashboard.
When it is not, the API returns error `3001 invalid credential` — which reads
like wrong keys and sends you looking in the wrong place.

Add every egress IP the production deployment can call from. On a platform with
dynamic egress addresses, use a static-IP egress option; a rotating IP will
fail intermittently, which is worse than failing outright.

### 2.3 Webhook reachability

The notification URL is sent per-payment as `notification_url`, derived from
`APP_URL`. It must be publicly reachable over HTTPS. If it is not, dLocal takes
the customer's money and the order never becomes `PAID` — the browser redirect
is never treated as proof of payment, by design.

Verify after deploying: place a sandbox payment and confirm the order reaches
`PAID` without anyone touching it manually.

### 2.4 A real sandbox transaction

Before going live, run at least one end-to-end sandbox payment per method the
shop will offer: card, and bank transfer at minimum. This repository contains
no credentials, so no live round-trip has ever been made from it — first
contact with the sandbox is the real test of the integration.

Confirm for each: order created with a `UK-DDMMYYYY-N` number *before* the
payment, webhook received and signature-verified, order transitions to `PAID`,
receipt PDF downloads, QR verifies.

### 2.5 Switch to production

Set `DLOCAL_ENVIRONMENT=production` and swap to production credentials — they
are environment-paired, so sandbox keys fail against the production host.

`inspectConfig()` raises an **error** if `NODE_ENV=production` while
`DLOCAL_ENVIRONMENT=sandbox`. Do not launch past that error: it means real
customers are being taken through a checkout that will never settle.

---

## 3. Deployment steps — engineer

### 3.1 Secrets

Generate `SESSION_SECRET` and `RECEIPT_TOKEN_SECRET` separately, 32 characters
minimum, never reused between environments:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

### 3.2 Database

Provision PostgreSQL 16, set `DATABASE_URL`, set `DATABASE_SSL=require` for a
managed provider, then:

```bash
npm run db:migrate
```

Confirm backups are configured and restorable. This database is the sole
authority for orders and payments; IPFS holds media only.

### 3.3 Scheduled sweeps

Two, and both fail silently if you skip them.

**Unpaid orders must expire**, or reserved stock is never released. **Pending
refunds must be reconciled**, or a refund dLocal completed without a delivered
notification stays open forever and the customer is never told.

Preferred — system cron, with `CRON_SECRET` left unset:

```
*/15 * * * * cd /srv/uniquekitchen && npm run task:expire-orders
5,15,25,35,45,55 * * * * cd /srv/uniquekitchen && npm run task:reconcile-refunds
```

The refund sweep is offset by five minutes so the two are not competing for the
same pool connections and the same dLocal rate limit on the hour. Ten minutes is
not impatience — a refund can legitimately sit pending for days; the cadence is
about catching a *dropped notification* promptly.

Platform schedulers that cannot run a shell: set `CRON_SECRET` and POST to
`/api/tasks/expire-orders` or `/api/tasks/reconcile-refunds` with
`Authorization: Bearer $CRON_SECRET`. Both routes answer **503** until that
secret is set, and 401 to a wrong one.

**This step is easy to skip and fails silently** — nothing breaks visibly, stock
simply stops being released and the shop gradually reports itself out of stock.
`task:reconcile-refunds` exits non-zero when it finishes with unresolved rows,
so a cron that mails on failure will tell you; the message names the
`order_refund_id` to look up in the dLocal dashboard.

### 3.4 Email

Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`.
Configure SPF, DKIM and DMARC for the sending domain, or order confirmations
will land in spam.

`EMAIL_FROM` has no default, and a relay configured without it counts as **not
configured** — `inspectConfig()` reports it as an error. That is deliberate: a
default would send under a domain the business does not own, and the relay
would reject or spam-file every message while the queue drained and each row
read SENT.

Until both `SMTP_HOST` and `EMAIL_FROM` are set, messages queue in
`notifications` with status `PENDING` and are visibly unsent. Nothing claims
delivery it did not achieve.

Then schedule the drain, alongside the expiry sweep:

```
0,5,10,15,20,25,30,35,40,45,50,55 * * * * cd /srv/uniquekitchen && npm run task:send-emails
```

Most messages go out sooner than that, through a post-response hook on the
request that queued them. The cron is what retries the ones that did not —
a relay that was briefly down, an invocation killed mid-drain, or everything
that accumulated before SMTP was configured. **Skipping it means a failed send
is never retried.**

Verify with a real order: place one, then check the queue drained.

```sql
SELECT template, recipient, status, attempts, error, sent_at
  FROM notifications ORDER BY created_at DESC LIMIT 10;
```

Anything stuck in `SENDING` is a drain that was killed mid-flight; anything in
`FAILED` carries the relay's own rejection in `error` and will be retried on a
backoff until it has used six attempts.

Add this one to whatever you use for alerting. It returns the messages that
have given up, which no future drain will touch:

```sql
SELECT count(*) FROM notifications WHERE status = 'FAILED' AND attempts >= 6;
```

A non-zero count means some customer was never told something. `npm run
task:send-emails` also prints the same warning and exits non-zero.

### 3.5 Media

Set `PINATA_JWT`, `PINATA_GATEWAY` and `NEXT_PUBLIC_MEDIA_GATEWAY`. The JWT is
server-only and must never be prefixed `NEXT_PUBLIC_`.

### 3.6 Origin and TLS

Set `APP_URL` and `NEXT_PUBLIC_APP_URL` to the production origin, no trailing
slash, HTTPS. A wrong value breaks payment callbacks and receipt QR codes at
the same time.

### 3.7 Administrator account

```bash
npm run create-admin -- you@yourdomain.ng "Your Name"
npm run create-admin -- colleague@yourdomain.ng "Their Name" --staff
```

It prompts for the password with echo off and applies the same strength rules
and scrypt hashing the application uses, so the account is identical to one the
app would have made. The address is marked verified — whoever ran the command
had database credentials, which is a stronger claim on it than clicking a link,
and there may be no mail relay configured yet.

Run it again for an address that already exists and it raises the role after
confirming; it will not touch the password unless you pass `--reset-password`.
Being run twice should not silently change somebody's credentials.

For non-interactive provisioning set `ADMIN_PASSWORD` in the environment. Never
pass a password as an argument — argv is visible in `ps` to every user on the
machine and is written to shell history. The script has no option to accept one
that way.

Sign in with it at `/signin`, which lands on `/admin/orders`. There is no
separate admin login — a second door into the same building is a second lock to
get wrong. A staff session lasts 12 hours rather than the customer's 30 days.

A signed-in customer who guesses the URL gets a 404, not a 403, so a curious
shopper cannot confirm there is an order desk here to attack.

### 3.8 Final gate

```bash
npm run verify              # typecheck + lint + unit tests + build
npm run test:integration    # needs a live PostgreSQL
npm run e2e                 # build into .next-e2e + Playwright
```

All must pass. Then walk the shop as a customer on a phone and on a desktop:
browse, search, add to cart, check out, pay in sandbox, download the receipt,
scan the QR, track the order. Watch the browser console for errors and the
network tab for failed requests.

Then walk the order desk as staff: sign in, find that order in `/admin/orders`,
open it, move it through processing → shipped → delivered, and confirm each step
appears in the customer's own tracking page and queues one email. Sign out and
confirm `/admin/orders` no longer resolves.

---

## 4. Security review before launch

- [ ] No secret is prefixed `NEXT_PUBLIC_`. Run `node scripts/scan-bundles-for-secrets.mjs` against a production build.
- [ ] `DLOCAL_SECRET_KEY`, `PINATA_JWT` and SMTP credentials appear in no log.
- [ ] Webhook signatures are verified and replay is rejected.
- [ ] Order status is server-authoritative; no browser redirect marks an order paid.
- [ ] No card number, CVV or card authentication data is stored anywhere.
- [ ] `/orders/{n}` and `/orders/{n}/receipt` 404 identically for an unknown order and someone else's order.
- [ ] `/verify/{n}` renders identically for an unknown order and a bad token, and exposes no address, contact detail or line item.
- [ ] Admin routes are protected server-side, not by hiding UI.
- [ ] Rate limits are in place on upload and authentication endpoints.

---

## 5. Engineering work still open

Recorded honestly so nobody launches assuming these exist. Verified against the
codebase, not remembered:

| Area | State |
| --- | --- |
| Transactional email | **Implemented.** All ten render, are tested, and have a real trigger site: order created (`orders.ts`), payment succeeded / failed / awaiting-transfer (`payments.ts`), and confirmed / shipped / out-for-delivery / delivered / cancelled from the order desk (`admin-orders.ts`). Cancellation also fires from the expiry sweep. The tenth, `order.refunded`, is queued by `settleRefund` at the moment dLocal
confirms the money went back — never by a staff member changing a warehouse
state, which is why moving an order to `RETURNED` sends nothing. Delivery requires the `task:send-emails` cron in §3.4; failures retry on a backoff and stop after six attempts, so watch the dead-letter query there. |
| Custom kitchen enquiry (Phase 6) | **Implemented.** `/kitchen-design` is a no-JS-safe enquiry flow with server validation, atomic `KQ-DDMMYYYY-N` references, duplicate-submission protection, customer access grants and a staff `/admin/kitchen` workflow. Quotes, internal notes, monotonic status transitions and audit events are now recorded server-side. |
| Admin dashboard (Phase 14) | **Implemented.** Order desk, catalogue/inventory, kitchen enquiries, reviews, customers, commerce settings (promotions/delivery zones), and system health are present and staff-gated server-side. Catalogue writes use schemas and transactional server services; kitchen updates now enforce workflow transitions and audit changes. |
| Staff accounts | **Implemented.** `npm run create-admin` creates or promotes one; see §3.7. Sign in at `/signin` — rate limited per email and per address, with one answer for every kind of failure. Covered by `tests/integration/signin.test.ts`. |
| Refunds | **Implemented.** Full and partial, from `/admin/orders/{number}`, through `POST /refunds`. The ceiling is money actually received, derived by one expression the form and the server both use, so the desk is never offered an amount the server will refuse. An order reaches `REFUNDED` or `PARTIALLY_REFUNDED` **only** from something dLocal itself said over an authenticated channel — the response to our own signed create, a signature-verified notification, or a status read we initiated — never from a browser, a form field, or a staff member asserting it. There is no code path that sets a refunded payment state by hand. Refunds are stock-neutral by design: `RETURNED` is the separate action that restores stock, because goods coming back and money going out are different facts. Covered by `tests/integration/refunds.test.ts` and `tests/unit/dlocal-refunds.test.ts`. Needs the `task:reconcile-refunds` cron in §3.3. Caveat: no refund has run against real sandbox credentials — see §5's note on dLocal below and `docs/DLOCAL-VERIFIED.md` §9 on the unverified status vocabulary. |

Receipts, order numbering, cart, checkout, the dLocal client and webhook
handling, order tracking, the email queue, sign-in, the order desk and the
storefront are implemented and tested.

No email has ever been delivered against a real SMTP relay in this project —
`SMTP_HOST` has never been configured here. The queueing, claiming and
rendering paths are covered by tests; the SMTP handshake itself is not, and
§3.4's verification step is how you confirm it end to end.
