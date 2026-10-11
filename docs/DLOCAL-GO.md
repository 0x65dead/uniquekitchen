# Paying through dLocal Go

How to configure, test, verify and recover the dLocal Go payment provider. What
is *known* about the Go API, and where each claim comes from, is a separate
document: [`DLOCAL-GO-VERIFIED.md`](./DLOCAL-GO-VERIFIED.md). This one is the
operator's.

Two providers are supported and they never mix. `payments.provider` records
which one opened each attempt, and every later decision about that payment —
which client to ask, which signature to verify, which refund API may touch it —
is routed from that column rather than from whatever the server is configured
with now. Switching providers therefore leaves in-flight payments
reconcilable instead of orphaned.

---

## 1. Configure

```bash
PAYMENT_PROVIDER=dlocal_go
DLOCAL_GO_API_KEY=<from the dLocal Go dashboard>
DLOCAL_GO_SECRET_KEY=<from the dLocal Go dashboard>
DLOCAL_GO_ENVIRONMENT=sandbox      # sandbox | production
```

- **`PAYMENT_PROVIDER` is the control, and it is final.** Name a provider and
  you get that provider. If its credentials are incomplete the answer is "not
  configured" — nothing falls back to the other provider, because a fallback
  either fails authentication or, when both credential sets happen to be
  present, charges the customer through a provider nobody chose and nobody can
  reconcile.
- Leave it unset and the provider is *inferred*, but only from an unambiguous
  signal: credentials present for exactly one of the two products. Credentials
  for both with no explicit choice is refused outright. An inferred selection is
  reported as a warning in **Admin → System health** (an error in production),
  because a deployment paying through a provider nobody named is working by
  luck.
- The API host is derived from `DLOCAL_GO_ENVIRONMENT`, never set directly.
  Sandbox keys do not authenticate against the production host.
- `DLOCAL_GO_ENVIRONMENT` defaults to `production` when `NODE_ENV=production`,
  and to `sandbox` otherwise. A production deployment that forgets it fails
  loudly rather than quietly collecting nothing in the sandbox. Running
  production against the sandbox is a hard error in preflight either way.
- Optional: `DLOCAL_GO_CHECKOUT_HOSTS=host.example` adds hosts to the list a
  provider-returned `redirect_url` may point at. The default list is
  `dlocalgo.com` and its subdomains, which is where the checkout page was
  observed. Add a host only after confirming it in the Go dashboard — this is
  the list that decides where a customer's browser may be sent.
- Both credentials are server-only. Neither may ever appear in a
  `NEXT_PUBLIC_` variable: the secret key signs the notifications that mark
  orders paid, so leaking it means anyone can mark any order paid.

`APP_URL` must be the public origin. Every URL handed to the provider is built
from it: `notification_url` (`/api/webhooks/dlocal`), `success_url`
(`/orders/{order}/pay/return`) and `back_url` (`/orders/{order}/pay`).

### The notification URL has to be reachable

The webhook is the only thing that may move an order to PAID. In local
development the provider cannot reach `localhost`, so expose a tunnel and set
`APP_URL` (and `NEXT_PUBLIC_APP_URL`) to the tunnel origin before testing.
Without that, a sandbox payment will complete at the provider and your order
will sit in `PROCESSING` until the expiry sweep asks the provider directly —
which is itself worth seeing once, but it is not the webhook path.

---

## 2. Check the configuration without taking a payment

```bash
# What this server believes: provider, environment, credential completeness.
# Admin → System health, or:
NODE_ENV=production npm run preflight:production
```

Authentication can be checked without creating anything:

```bash
curl -s -o /dev/null -w '%{http_code}\n' \
  -H "Authorization: Bearer $DLOCAL_GO_API_KEY:$DLOCAL_GO_SECRET_KEY" \
  https://api-sbx.dlocalgo.com/v1/me
```

`200` means the pair authenticates. `403` with code 3001 means wrong pair, or
sandbox keys pointed at the production host.

---

## 3. Test a sandbox payment end to end

1. Place an order in the shop. Keep the total **above the provider's minimum** —
   ₦1,000 was refused and ₦2,000 accepted in sandbox (code 5016, "Amount to
   low."), and the floor is the provider's to set.
2. Press **Pay**, enter the 11-digit NIN, and submit. The server creates the
   payment and redirects you to the provider's hosted checkout at
   `https://checkout-sbx.dlocalgo.com/validate/…`.
3. Confirm in the database — or in Admin → the order — that the attempt was
   recorded before you were redirected:

   ```sql
   SELECT provider, provider_order_id, provider_payment_id, state,
          provider_status, provider_status_detail, environment
     FROM payments
    WHERE order_id = (SELECT id FROM orders WHERE order_number = 'UK-…')
    ORDER BY attempt DESC LIMIT 1;
   ```

   Expect `provider = dlocal_go`, `provider_order_id` = the order number,
   `provider_payment_id` = `DP-…`, `state = PROCESSING`,
   `provider_status = PENDING`, `provider_status_detail = CREATED`,
   `environment = sandbox`. `provider_status_code` is null: Go does not return
   one and we do not invent one.
4. Pay on the provider's page with its sandbox instrument.
5. You are returned to `/orders/{order}/pay/return`. **That page proves
   nothing.** It asks the provider, server to server, what actually happened —
   and the state it shows is the row that call wrote.
6. Confirm the money was recognised the way it is supposed to be:

   ```sql
   SELECT event_type, status, signature_verified, processed_at
     FROM payment_events
    WHERE payment_id = '<payments.id>'
    ORDER BY processed_at;
   ```

   A `payment.notification` row means the webhook arrived, was verified and was
   applied. A `payment.polled` row means the return page or the sweep got there
   first. Either is correct; both appearing is normal and is deduplicated.
7. The order should be `PAID`, its fulfilment `CONFIRMED`, the stock
   reservation converted to a sale, and exactly one "payment received" email
   queued in `notifications`.

### Verifying the webhook on its own

A notification is accepted only if its `Authorization` header is
`V2-HMAC-SHA256, Signature: <hex>` where the signature is HMAC-SHA256 over
`API_KEY + rawBody`, keyed with the secret key. An unsigned or missigned
request gets a `401` and nothing is read from it. A correctly signed one for a
payment the provider does not have gets `404` and changes nothing: the body is
never trusted for status, only for *which payment to go and ask about*.

If the provider's dashboard offers a "test notification", send one and expect a
`401` (its body will not name a payment of yours) or a `404` — not a `200`.
Receiving a real sandbox notification and seeing it applied is the one part of
this integration that rests on documentation rather than on observation; see
`DLOCAL-GO-VERIFIED.md` §5.

---

## 4. Recovering a creation whose outcome is unknown

**The problem.** Go documents no way to look a payment up by the merchant
`order_id` we chose. So when `POST /v1/payments` times out, there is no question
we can ask that distinguishes "no payment was created" from "a payment was
created and we lost the answer".

**What the application does.** It refuses to send that creation again. The
attempt is left `PENDING` with no provider payment id, a
`payment.create_ambiguous` event and an `audit_logs` row are written, and the
customer is told plainly that nothing has been charged and that somebody is
checking. While that marker exists:

- pressing **Pay** again does not reach the provider;
- the expiry sweep leaves the order alone and logs its number every run, rather
  than cancelling an order that may already be paid and releasing stock that may
  already be sold.

A `400` with code 5009 (`Order id is duplicated.`) is treated the same way, for
the opposite reason: it is positive evidence that a payment *does* exist for our
key, and still no way to learn its id.

**How an operator resolves it.**

1. Find the order number in the sweep's log, or in `audit_logs`:

   ```sql
   SELECT a.created_at, o.order_number, a.metadata
     FROM audit_logs a
     JOIN payments p ON p.id::text = a.entity_id
     JOIN orders o ON o.id = p.order_id
    WHERE a.action = 'payment.create_ambiguous'
    ORDER BY a.created_at DESC;
   ```

2. Search the dLocal Go dashboard for that `order_id` (the order number, or the
   order number with a `-R2`-style retry suffix).

3. **If a payment exists there**, take its `DP-…` id and record it. The command
   reads the payment from the authenticated API, matches it to the local
   attempt by provider payment id or by the echoed `order_id`, and records it
   through the ordinary transactional path — which re-checks the amount, the
   currency, the merchant order id and the provider before changing anything:

   ```bash
   npm run task:reconcile-go-payment -- DP-271183
   ```

   It cannot invent a payment, cannot be told an amount, and cannot mark an
   order paid on its own say-so. If the provider says `PENDING`, the order stays
   unpaid and the customer can be sent back to the checkout link.

4. **If no payment exists there**, cancel the order in Admin, which releases the
   reservation. The customer can order again.

If the customer pays a payment we never recorded, the notification resolves it
without any of the above: the handler reads the payment from the API, matches it
by the `order_id` we chose before the POST went out, and records it — including
on an order the sweep had already expired, because a provider confirmation is a
fact and an expiry is only our inference.

---

## 5. Refunds are not supported for Go payments

Deliberately, and enforced in three places:

- `startRefund` refuses a payment whose `provider` is not `dlocal`, **before**
  writing a refund row, with a message the order desk can act on: refund it in
  the provider's dashboard, then record it against the order manually.
- The refund reconciler polls payins refunds only, so no Go row could be polled
  against endpoints that would not recognise its id.
- A refund-shaped Go notification is refused rather than read as a payment.

The reason is not effort: **no Go refund endpoint appears in any documentation
this repository holds.** Everything in `src/server/dlocal/refunds.ts` is written
against the payins refund API, whose `POST /refunds` keys on a payins payment
id; handing it a `DP-…` id would at best 404 and at worst, if the id spaces ever
overlapped, refund somebody else's payment. Guessing an endpoint that moves
money out is not a thing to do.

To lift this, obtain the Go refund documentation, record it in
`DLOCAL-GO-VERIFIED.md`, and implement it as a Go-specific path — not by
loosening the gate.

---

## 6. Going to production

In this order, and not before:

1. A sandbox payment has been completed end to end, including a verified
   notification, and `PAYMENT_SANDBOX_VERIFIED_AT` records when.
2. Production credentials are in place, `DLOCAL_GO_ENVIRONMENT=production`, and
   `PAYMENT_PROVIDER=dlocal_go` is set **explicitly**.
3. `APP_URL` and `NEXT_PUBLIC_APP_URL` are the real public origin and match each
   other, so the notification URL the provider is given is reachable.
4. `NODE_ENV=production npm run preflight:production` passes. It is an error to
   run production against the Go sandbox, to leave the provider unnamed, or to
   be missing a Go credential.
5. A low-value real payment and its webhook have been seen working, and
   `PAYMENT_PRODUCTION_VERIFIED_AT` records when.

Switching provider or environment is an explicit operator decision, never a
side effect of a deploy. Payments already open at the other provider are not
re-sent: `startPayment` refuses an attempt whose `payments.provider` is not the
selected one and says so, so the customer is told to contact you rather than
being charged twice.
