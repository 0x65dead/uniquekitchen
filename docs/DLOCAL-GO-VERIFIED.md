# dLocal Go integration — what is verified, and how

The companion to [`DLOCAL-VERIFIED.md`](./DLOCAL-VERIFIED.md), for the **other**
dLocal product. dLocal Go is not the payins API with a different host: it has
its own authentication scheme, its own notification signature, its own error
codes and its own, much smaller, documented surface.

Rule for this repository, unchanged from payins: if a field, endpoint, header or
status value is not recorded here, it does not get written into
`src/server/dlocal/go-*.ts`.

## Sources

| Source | Status | Covers |
| --- | --- | --- |
| The dLocal Go API documentation supplied with this task | **primary** | Base URLs, `POST /v1/payments`, `GET /v1/payments/{id}`, the `Authorization: Bearer API_KEY:API_SECRET` scheme, the creation request fields, the creation response fields, the notification payload and its signature construction. |
| Live sandbox responses, `api-sbx.dlocalgo.com`, 2026-10-11 | **primary** | Everything in §2–§4 and §6 marked *observed*. Captured with the project's own sandbox credentials against the sandbox host only. No production call was made and no credential value is recorded here. |
| dLocal payins documentation (`dlocal-reference/`) | **not a source for Go** | Shares a company and a status-code *style*, nothing more. Go returns no `status_code`, no `payment_method_flow` and no bank-transfer object, and its notification signature is a different construction. Reading payins facts across is exactly the mistake this file exists to prevent. |

Two things follow from that table, and the implementation is shaped by both:

- **Payment creation and retrieval are verified end to end.** They were exercised
  against the sandbox, and the response field set in §3 is the one the code
  parses.
- **The notification contract is documented but not yet observed.** No sandbox
  notification has been received by this deployment, because that needs a
  completed sandbox checkout delivered to a publicly reachable URL. The
  verification is implemented exactly as documented and is covered by unit tests
  that compute the digest independently — but "documented and tested" is not
  "seen in the wild", and `docs/DLOCAL-GO.md` lists the manual step that closes
  the gap.

---

## 1. Authentication

**Verified** (supplied documentation; observed).

```
Authorization: Bearer API_KEY:API_SECRET
```

One header. No date header, no signature, no version header. The two halves are
joined by a single colon and are not interchangeable.

- `GET /v1/me` with the project's sandbox pair → **HTTP 200**, body keys
  `merchant_id`, `kyc_level`, `kyc_level_status`, `is_limit_exceeded`,
  `is_in_fraud_review`, `currency`, `current_balance`, `available_balance`,
  `in_transit_balance`. The account's `currency` is `NGN` and `kyc_level_status`
  is `COMPLETED`.
- The same call with a wrong pair → **HTTP 403**, body
  `{"code":3001,"message":"Invalid Credentials."}`.

Both credentials are server-only. Neither is exposed through a `NEXT_PUBLIC_`
variable, and the same eslint boundary and single-reader rule that protect the
payins secret protect these (`src/lib/config.ts` is the only reader of
`process.env`).

## 2. Hosts

**Verified** (supplied documentation; sandbox observed).

| Environment | Base URL |
| --- | --- |
| Sandbox | `https://api-sbx.dlocalgo.com` |
| Production | `https://api.dlocalgo.com` |

Derived from `DLOCAL_GO_ENVIRONMENT`, never configured separately: Go sandbox
credentials do not authenticate against the production host, so a separately
settable URL would only create a way to point live credentials at the sandbox.

The checkout host is **not** named in the supplied documentation. What was
observed is `https://checkout-sbx.dlocalgo.com/validate/<token>` (sandbox,
2026-10-11). `isGoCheckoutUrl` therefore validates at the registrable-domain
level — `dlocalgo.com` and its subdomains, HTTPS only, no embedded credentials —
rather than pinning the one subdomain we have seen, because refusing a
legitimate redirect strands a customer who has a real payment waiting.
`DLOCAL_GO_CHECKOUT_HOSTS` exists for an operator who confirms a host outside
that domain in the Go dashboard.

## 3. Create and retrieve a payment

**Verified** (supplied documentation; observed).

`POST /v1/payments`. Required by the documentation: `currency` (uppercase
ISO-4217) and `amount` (a number **in that currency**, not in minor units).
Also supported, and all sent by this integration: `country`, `order_id`,
`payer`, `description`, `success_url`, `back_url`, `notification_url`.

The exact body this application sends for a Nigerian order, asserted in
`tests/unit/dlocal-go-payments.test.ts`:

```json
{
  "amount": 20000,
  "currency": "NGN",
  "country": "NG",
  "order_id": "UK-11102026-3",
  "payer": {
    "name": "…", "email": "…", "phone": "…",
    "document": "<11-digit NIN>", "document_type": "NIN",
    "user_reference": "UK-11102026-3"
  },
  "notification_url": "https://…/api/webhooks/dlocal",
  "success_url": "https://…/orders/UK-11102026-3/pay/return",
  "back_url": "https://…/orders/UK-11102026-3/pay",
  "description": "Unique Kitchen order UK-11102026-3"
}
```

`document_type: "NIN"` is Nigeria's documented payer document type. It is sent
only when an 11-digit NIN is actually held, and only together with `document`:
the sandbox creates a payment happily without either, and a placeholder
document is worse than none because it is indistinguishable from a real one in
the provider's records. The NIN is sent to the provider and is never persisted,
logged, emailed or written to `payment_events` (`sanitiseProviderPayload`).

The 200 response, **field for field as observed**:

```
id                       "DP-271183"
amount                   20000
currency                 "NGN"
balance_currency         "NGN"
country                  "NG"
description              "…"
created_date             "2026-10-11T11:18:31"      (no timezone; kept as received, never parsed)
status                   "PENDING"
status_detail            "CREATED"
order_id                 "UK-…"                      (the key we sent, echoed)
notification_url         "…"                         (echoed)
success_url              "…"                         (echoed)
back_url                 "…"                         (echoed)
redirect_url             "https://checkout-sbx.dlocalgo.com/validate/<token>"
merchant_checkout_token  <32 characters>
direct                   false
payer                    { first_name, last_name, email, document_country }
taxes                    []
```

Note what is **absent**, and therefore never read, stored or invented:
`status_code`, `payment_method_id`, `payment_method_flow`, `approved_date`,
`bank_transfer`, `ticket`, and any expiry timestamp. Note also that the echoed
`payer` does **not** contain the document we sent.

`GET /v1/payments/{payment_id}` → **HTTP 200** with the same field set
(observed, same payment). This is the authoritative read the notification
handler and the expiry sweep both use. An unknown id → **HTTP 404**
`{"code":4000,"message":"Payment not found."}`.

There is **no documented endpoint that looks a payment up by merchant
`order_id`** — the payins `GET /orders/{order_id}` has no Go equivalent in the
supplied documentation. That single absence is what shapes the recovery design
in `docs/DLOCAL-GO.md`: a creation whose response is lost cannot be resolved by
asking, so it is never re-sent automatically.

## 4. A repeated `order_id` is refused

**Verified** (observed).

Re-sending `POST /v1/payments` with an `order_id` that already has a payment →
**HTTP 400** `{"code":5009,"message":"Order id is duplicated."}`.

A second payment is *not* created. This is a provider-side guard on the merchant
key, and it is why a *deliberate* operator retry cannot double charge. The
application still never retries a creation automatically: 5009 proves a payment
exists but does not reveal its id, which leaves the attempt needing an operator
either way (see `payment.create_ambiguous` in `docs/DLOCAL-GO.md`).

## 5. Notifications

**Documented; not yet observed.** Supplied documentation.

- Body: a payment id and nothing else that is acted on — `{"payment_id":"DP-283"}`.
- Header: `Authorization: V2-HMAC-SHA256, Signature: <hex-signature>`.
- Signature: **HMAC-SHA256, keyed with the Go secret key, over the Go API key
  concatenated with the exact raw request body.**

```
signature = hex( HMAC-SHA256( secretKey, apiKey + rawBody ) )
```

The scheme *name* is the same string payins uses; the construction underneath is
not — payins signs `x-login + x-date + body`. There is no `X-Date` in a Go
notification. `src/server/dlocal/go-signature.ts` implements this and nothing
else, and `handleNotification` forks on which configured secret verifies the raw
bytes rather than on anything in the body.

Because the status is not read from the notification at all — the id is used to
re-read the payment over the authenticated API — a replayed, truncated or
status-bearing notification cannot move an order on its own say-so.

## 6. Error codes seen

**Verified** (observed).

| Code | HTTP | Message | Meaning taken |
| --- | --- | --- | --- |
| 3001 | 403 | `Invalid Credentials.` | Authentication failure. Wrong pair, or sandbox keys against production. |
| 4000 | 404 | `Payment not found.` | Definite: the provider has no such payment. |
| 5009 | 400 | `Order id is duplicated.` | A payment already exists for this merchant key. §4. |
| 5016 | 400 | `Amount to low.` | The order total is below the provider's minimum for this currency. Observed refused at ₦1,000 and accepted at ₦2,000 in sandbox on 2026-10-11; the floor is the provider's to set per merchant and currency, so no number is hard-coded. |

Any other code is carried through as a number and classified as unknown.

## 7. Status vocabulary, and how it is mapped

`PENDING` is documented as the initial status and was observed (with
`status_detail: "CREATED"`). `PAID` is the documented success status and is the
**only** value this integration treats as money having arrived.

`REJECTED`, `CANCELLED` and `EXPIRED` are mapped as terminal failures. Each is a
conservative mapping in a precise sense: misreading one of them can only deny a
sale we were told was dead, never pay for one that was not. Anything else —
including a status dLocal adds after this was written — classifies as `unknown`,
which records an event, leaves the payment where it is, and never releases
stock. The asymmetry is deliberate: a status wrongly treated as a failure costs
a retry, while a status wrongly treated as a payment gives away goods.

## 8. What is not implemented, and why

| Capability | State |
| --- | --- |
| Refunds | **Not supported.** No Go refund endpoint appears in any documentation this repository holds. `startRefund` refuses a Go payment before writing anything, with a message the order desk can act on, and the refund reconciler polls payins refunds only. Nothing is guessed. |
| Cancel a pending payment | Not implemented. No documented Go endpoint. The expiry sweep and the provider's own expiry govern instead. |
| Lookup by merchant `order_id` | Does not exist in the documentation. See §3 and the recovery procedure in `docs/DLOCAL-GO.md`. |
| Provider-issued expiry window | Not read. Go returns no expiry timestamp, so `payments.expires_at` stays null for Go and the configured TTLs govern. |
| Bank-transfer instructions | Not read. Go returns none; a Go payment is therefore never `AWAITING_TRANSFER`. |
| Payment method selection | Not sent. Go's hosted checkout lists what the merchant account has live, and the pay page drops its method chooser for Go rather than offering a choice that is not transmitted. |

## Re-verifying

Everything in §1–§4 and §6 can be re-checked against the sandbox with the
project's own credentials; the procedure is in `docs/DLOCAL-GO.md`. Before a
production launch, confirm §5 against a real sandbox notification — that is the
one part of this file that rests on documentation alone.
