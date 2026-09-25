# dLocal integration — what is verified, and how

This file exists so that no dLocal API detail enters the codebase without a
traceable source. Every claim below cites a file in `docs/dlocal-reference/`,
and that folder holds the primary material itself rather than links to it —
**`docs.dlocal.com` returns HTTP 403 to automated clients**, so the live
documentation cannot be re-read on demand.

Rule for this repository: if a field, endpoint, header or status value is not
quoted here, it does not get written into `src/server/dlocal/`.

## Sources

| Source | Status | Covers |
| --- | --- | --- |
| `dlocal-reference/dlocal-supplied-document.txt` | **primary** | Nigeria country reference, payment-method matrix, request parameters, auth headers. Extracted from the `.docx` supplied with the brief. |
| `dlocal-reference/openapi-payins-2.1.json` | **primary** | The complete dLocal payins OpenAPI 3.1 document, API version 2.1 — 70 paths with full request/response schemas. Recovered from the readme.io page state of the archived API reference. |
| `dlocal-reference/archived-*.txt` | **primary** | Narrative documentation pages, recovered from the Internet Archive. Snapshot timestamps are in each file's header and in `dlocal-reference/README.md`. |
| `dlocal-reference/official-example-*.{js,py,go}` | **primary** | dLocal's own signing implementations from `github.com/dlocal/Starter-Code-Examples`, the official dLocal GitHub organisation. |
| npm registry | **not a source** | No official dLocal package is published. The `dlocal*` packages there are third-party or unrelated, so none is authoritative and none is used. |

Three independent implementations (dLocal's JS, Python and Go samples) and the
narrative signature page agree exactly on the signing scheme. That agreement is
what moved the signature from "guessed" to "verified" — a single source would
not have been enough.

---

## 1. Authentication and request signing

**Verified.** `archived-generate-signature.txt`, corroborated by all three
official code samples.

The signed message is the concatenation, with **no delimiters**, of:

```
x-login + x-date + requestBody
```

Quoted verbatim: *"Concatenate the values as: `x-login + x-date + requestBody`
(all as strings, no delimiters)."* And again in the header table: *"Use the
format: `V2-HMAC-SHA256, Signature: <hmac(secretKey, "X-Login+X-Date+RequestBody")>`"*.

- Algorithm **HMAC-SHA256**, keyed with the **secret key**.
- Digest encoding: *"the signature in hexadecimal lowercase format."*
- For a request with no body (e.g. `POST /payments/{id}/cancel`), the body
  component is the empty string — the samples concatenate the serialised body
  unconditionally.

Headers, quoted from the page's own table:

| Header | Value |
| --- | --- |
| `X-Date` | *"ISO8601 Datetime with Timezone. Example: `2018-07-12T13:46:28.629Z`"* — millisecond precision, `Z` suffix |
| `X-Login` | *"Identifies the merchant making the request."* |
| `X-Trans-Key` | *"Used along with x-login to authenticate the request."* |
| `Content-Type` | *"Always complete `application/json`"* |
| `X-Version` | *"Current API Version number: 2.1"* |
| `User-Agent` | *"Identifies the application type, operating system, or software version"* |
| `Authorization` | `V2-HMAC-SHA256, Signature: <signature>` |

The `X-Date` format is load-bearing: it is both a signature input and a header,
so the *same string* must be used in both places. The Go sample formats it as
`2006-01-02T15:04:05.999Z` and the Python sample as
`strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"`, both producing the documented
shape. The supplied document lists an incorrect `x-date` as a known cause of
signature failure, which is why it is generated per request and never cached.

### Credential names

**Verified.** dLocal's own TypeScript sample on the signature page reads
`process.env.DLOCAL_X_LOGIN` and `process.env.DLOCAL_SECRET_KEY`. This project
uses dLocal's own naming rather than inventing its own:

| Variable | Dashboard name |
| --- | --- |
| `DLOCAL_X_LOGIN` | x-login |
| `DLOCAL_TRANS_KEY` | x-trans-key |
| `DLOCAL_SECRET_KEY` | secret key |

All three come from the Merchant Dashboard under **Settings → Integration**.
All three are server-only and must never reach the browser bundle; the layering
rule in `eslint.config.mjs` and the single-reader rule in `src/lib/config.ts`
are what enforce that mechanically.

Credentials are environment-specific — sandbox keys fail against production and
vice versa. `payments.environment` is a stored column so that a payment record
states which environment produced it.

---

## 2. Hosts

**Verified.**

| Environment | Base URL | Source |
| --- | --- | --- |
| Production | `https://api.dlocal.com` | `servers[].url` in the OpenAPI document; the supplied document's cURL examples. |
| Sandbox | `https://sandbox.dlocal.com` | `archived-make-a-test-payment.txt`, where `https://sandbox.dlocal.com/payments` appears throughout; the official JS sample sets `apiURL = 'https://sandbox.dlocal.com/secure_payments'`. |

There is a second host split that matters, quoted from `archived-create-payment.txt`:

> - For **payments with credit card information** (e.g., card number, expiration date, CVV), use `https://api.dlocal.com/secure_payments`.
> - For **card payments** with a `card_id` or `token`, use `https://api.dlocal.com/payments`.

This project never touches `/secure_payments`. See §7.

---

## 3. Endpoints in use

**Verified** against `openapi-payins-2.1.json` (the machine-readable spec).

| Operation | Method and path |
| --- | --- |
| Create payment | `POST /payments` |
| Read payment status | `GET /payments/{payment_id}/status` |
| Read full payment | `GET /payments/{payment_id}` |
| Cancel a pending payment | `POST /payments/{payment_id}/cancel` |
| Create refund | `POST /refunds` |
| Read refund | `GET /refunds/{refund_id}` |
| Read refund by *our* refund id | `GET /orders/refunds/{order_refund_id}` |
| List payment methods | `GET /payments-methods` |
| Look up by *our* order id | `GET /orders/{order_id}` |

Cancelling takes no request body — the supplied document says so for the
enrollment variant (*"with no request body"*) and the OpenAPI operation declares
no `requestBody` for the payment variant.

### `order_id` is one payment, not a group

`GET /orders/{order_id}` takes *"ID given by the merchant in their system"* — the
same field `POST /payments` accepts — and its 200 response is a single object
with a single `payment_id`. So dLocal treats the merchant's `order_id` as a 1:1
handle on one payment, not a bucket that several attempts can share. Rejection
code **307 is "Duplicated payment"**, which is what reusing one should be
expected to earn.

Two consequences, both load-bearing for this application:

1. **A retry needs its own `order_id`.** A rejected card is not the end of the
   order — the buyer tries again — but the second attempt cannot reuse the
   first's provider order id. The first attempt sends the bare order number
   (`UK-14092026-1`) so the common case reconciles against the dashboard with no
   translation, and each subsequent attempt appends its attempt number
   (`UK-14092026-1-R2`). The customer-facing number never changes; only the
   per-attempt provider key does. This is why `payments.provider_order_id`
   carries a UNIQUE index: it is our own guard against sending one key twice.

2. **It is the recovery path for a lost response.** If `POST /payments` times out
   we do not know whether dLocal created the payment, and retrying blindly risks
   charging twice. `GET /orders/{order_id}` answers the question using only the
   key we chose before making the call, with no provider id needed: 404 means it
   never landed and is safe to re-send, a payment body means it did.

---

## 4. `POST /payments` request contract

**Verified** from the OpenAPI request schema. Required at the top level:

| Field | Type | Notes |
| --- | --- | --- |
| `amount` | number | Major units with decimals, **not** kobo. Converted at the boundary only. |
| `currency` | string | `NGN` |
| `country` | string | `NG` |
| `payment_method_flow` | string | `REDIRECT` or `DIRECT` |
| `payer.name` | string | |
| `payer.email` | string | |
| `payer.document` | string | Nigeria: the 11-digit NIN. See §6. |
| `order_id` | string | |

Optional and used here: `payment_method_id`, `description`,
`notification_url`, `callback_url`, `payer.phone`, `payer.user_reference`,
`payer.address.{state,city,zip_code,street,number}`.

`order_id` is *"ID of the capture given by the merchant in their system. Think
of it as an external ID of the capture."* **This is where the `UK-DDMMYYYY-N`
order number goes**, and it is what makes the brief's architecture work: the
order and its number exist before the payment, and the number is handed to
dLocal as the merchant reference. `payments.provider_order_id` holds our
number, `payments.provider_payment_id` holds theirs, and the two identity
domains never collide.

`notification_url` is per-payment — *"Notifications will be sent in every change
of status of a payment to the `notification_url` specified by the merchant"* —
so the webhook URL is supplied on each request rather than configured globally.

`callback_url` is where *"the payer will be redirected ... after completing the
payment"*. It is a browser redirect and therefore **never proof of payment**.

### Response

**Verified** from the OpenAPI 200 examples. A `REDIRECT` payment returns:

```json
{
  "id": "D-4-75c7473a-ab86-4e43-bd39-c840268747d3",
  "amount": 100.00, "currency": "MXN", "country": "MX",
  "payment_method_id": "OX", "payment_method_type": "TICKET",
  "payment_method_flow": "REDIRECT",
  "created_date": "2018-12-26T20:37:20.000+0000",
  "status": "PENDING", "status_detail": "The payment is pending", "status_code": "100",
  "order_id": "5346523564",
  "notification_url": "http://merchant.com/notifications",
  "redirect_url": "https://sandbox.dlocal.com/collect/pay/pay/M-0aa0cc00-..."
}
```

A `DIRECT` payment returns a `ticket` object instead of `redirect_url`
(number, barcode, expiration, provider name and logo). `approved_date` appears
only once a payment is approved.

---

## 5. Payment statuses

**Verified.** `archived-payment-status-codes.txt`.

| `status` | `status_code` | Meaning |
| --- | --- | --- |
| `PENDING` | 100 | The payment is pending. |
| `PAID` | 200 | The payment was paid. |
| `REJECTED` | 300 | The payment was rejected. |
| `CANCELLED` | 400 | The payment was cancelled. |
| `AUTHORIZED` | 600 | The payment was authorized. |
| `VERIFIED` | 700 | The payment was verified. |

Pending sub-code `101` is *pending 3D Secure authentication*. Rejection
sub-codes run 300–342 and include 301 rejected by bank, 302 insufficient
amount, 307 duplicated payment, 309 card expired, 315 invalid security code,
320 3D-Secure required, 330 card not enrolled for 3DS, 331 user cancelled,
340 payment expired, 341 3DS challenge not completed, 342 invalid document.
The full table is in the archived file.

Only `PAID` marks an order paid. `AUTHORIZED` and `VERIFIED` are not captures
and must not be treated as money received.

### Forcing a status in sandbox

Quoted verbatim: *"You can test different status codes in Sandbox by sending the
desired status code in the `description` field."*

This is the mechanism for the sandbox test path required by the brief, and it is
also a hazard: `description` is otherwise a natural place to put an order
summary. In sandbox the description is therefore a status directive, never free
text.

---

## 6. Nigeria country reference

**Verified.** `dlocal-supplied-document.txt`.

| Field | Value |
| --- | --- |
| Country code | `NG` |
| Currency code | `NGN` |
| Amount decimals | `2` |
| Document name | `NIN` |
| Document format | 11 digits |
| Document required | **Yes** |

Two decimals is why money is stored as integer kobo and converted only at the
provider boundary (`src/lib/money.ts`).

The mandatory 11-digit NIN is a **payment-step** field, not a checkout field:
`checkoutSchema` deliberately carries no payment data, because the order is
created before the payment exists. The NIN is collected on the payment screen
and validated there.

dLocal's Nigerian entity, quoted: *"Demerge Nigeria Limited... licensed by the
Central Bank of Nigeria as a Payment Solution Service Provider."*

### Payment methods available in Nigeria

| `payment_method_id` | Name | Type | Flows | Minimum |
| --- | --- | --- | --- | --- |
| `CARD` | Cards (generic) | `CARD` | `DIRECT`, `REDIRECT` | 51 NGN |
| `OW` | OPay Wallet | `WALLET` | `REDIRECT` | 51 NGN |
| `OP` | OPay Recurring | `WALLET` | `DIRECT`, `REDIRECT` | 51 NGN |
| `GW` | Paga Wallet | `WALLET` | `REDIRECT` | **15,000 NGN** |
| `IO` | Bank Transfer | `BANK_TRANSFER` | `DIRECT`, `REDIRECT` | 51 NGN |
| `NG` | Bank Transfer (Direct Debit) | `BANK_TRANSFER` | `REDIRECT` | 200 NGN |

Card brand IDs: `VI` Visa, `VD` Visa Debit, `MC` Mastercard, `MD` Mastercard
Debit, `VE` Verve. Verve numbers may be 16, 18 **or** 19 digits.

On brand selection, quoted: *"To offer all the card options that may be
available in your integration, send the `payment_method_id` as `CARD`."* So the
storefront offers one Card option, not a brand picker.

Paga's 15,000 NGN minimum is more than 290× the card minimum, so methods are
filtered against the order total rather than listed unconditionally — otherwise
a customer picks a method that cannot take their payment.

`OP` expires in 30 minutes, `OW` in 24 hours. `NG` uses the **BVN** as
`payer.document` rather than the NIN, and its enrollment notification is
delayed up to 24 hours.

### Bank transfer

Nigeria supports **Static Virtual Accounts** (one per merchant) and **Dynamic
Virtual Accounts** (one per transaction). Expiration is *"1 or 7 days, depending
on the provider."*

Account details are therefore **provider-supplied per transaction**. This is why
`payments.bank_transfer` is a `jsonb` column carrying exactly what dLocal
returned, and why no bank account is hard-coded anywhere in this repository.

---

## 7. Card data and PCI scope

**Decision, recorded here because it explains the architecture.**

The supplied document states that full-API card collection *"requires compliance
with PCI DSS"*. This project does not implement it. No card field is ever
rendered, posted to, or logged by this application, `/secure_payments` is never
called, and card entry happens entirely on dLocal's side via `REDIRECT`.

That is the reason checkout redirects rather than collecting a card number, and
it is why no migration in `db/migrations/` has a column that could hold one.

---

## 8. Notifications (IPN)

**Verified.** `archived-receive-notifications.txt`.

- Delivered by `POST` to the payment's `notification_url` on **every** status
  change. *"The body of the request will always be the payment object."*
- Verification, quoted verbatim: *"Simply take the `Authorization` HTTP header
  from the notification, and compare it with the one generated by you using your
  `X-Login` and `secretKey`, and the `X-Date` and Request body of the
  notification received. If the signature generated by you matched the one
  received on the `Authorization` HTTP header, then it is safe to assume that
  this is a valid message from dLocal."*

So the inbound scheme is the **same** construction as outbound: HMAC-SHA256 over
`X-Login + X-Date + rawBody`, compared against the `Authorization` header. Two
consequences for the handler:

1. It must read the **raw request body** before any JSON parsing. A parsed and
   re-serialised body will not reproduce the signature.
2. The comparison must be constant-time.

- Retries: *"Every 1 hour for 6 hours (up to 6 attempts)"*, then *"Every 12
  hours for 4 days"*, to a **maximum of 12 attempts**, until a `2xx` is
  received. So the handler must be idempotent — the same notification will
  legitimately arrive more than once — and must return `2xx` only when it has
  durably recorded the event.
- *"If you need to specify a port in the notification URL, it must be the
  standard HTTPS port 443 and the connection must use TLS 1.2."*

Notification body fields, from the page's example: `id`, `amount`, `status`,
`status_detail`, `status_code`, `currency`, `country`, `payment_method_id`,
`payment_method_type`, `payment_method_flow`, `payer{name,user_reference,email}`,
`order_id`, `notification_url`, `created_date`.

**Do not model the handler on `official-example-notifications.js`.** dLocal's own
sample reads the body without verifying the header at all. The narrative
documentation requires verification; the sample is kept in the reference folder
only so the discrepancy is on the record.

---

## 9. Refunds

**Verified** against `openapi-payins-2.1.json` (paths `/refunds`,
`/refunds/{refund_id}`, `/orders/refunds/{order_refund_id}`) and
`archived-refunds.txt`.

### Endpoints

Three are used, and a fourth is deliberately not:

| Operation | Method and path | Used |
| --- | --- | --- |
| Make a refund | `POST /refunds` | yes |
| Retrieve a refund | `GET /refunds/{refund_id}` | yes |
| Retrieve by our own id | `GET /orders/refunds/{order_refund_id}` | yes |
| Check refund status | `GET /refunds/{refund_id}/status` | **no** |

The status endpoint is skipped because the full `GET /refunds/{refund_id}`
returns everything it does plus the amount and the dates, for the same round
trip. It is listed here only because its schema is where the `status_code`
inconsistency below is visible.

### `POST /refunds` request

`payment_id` is the **only** required property in the spec. Five are sent:

| Field | Why |
| --- | --- |
| `payment_id` | Required. dLocal's id for the payment being refunded. |
| `amount` | Omitting it refunds the **whole payment** — the spec says *"If no amount is specified, the total payment"*. Always sent explicitly, so a partial refund can never become a full one through an omission. |
| `currency` | *"Required if `amount` is present."* |
| `notification_url` | *"If a refund is pending, the refund confirmation is sent asynchronously to this URL."* Without it a pending refund is only ever resolved by polling. |
| `order_refund_id` | *"ID given by the merchant in their system."* Our idempotency key, written to the database **before** the call, which is what makes recovery from a lost response possible. |

`amount` is a **number in major units with decimals** (`803.04`), never kobo —
`koboToProviderAmount` is the only thing allowed to produce it.

#### The seventeen fields that are not sent

The spec also accepts `beneficiary_name`, `beneficiary_lastname`, `bank`,
`bank_code`, `bank_account`, `bank_account_type`, `bank_branch`,
`bank_branch_name`, `document_type`, `document_id`, `phone`, `email`,
`address`, `city`, `description`, `custom_merchant_name` and `splits`.

The bank and document group is *"Recommended if the `type` of the payment is
`TICKET` or `BANK_TRANSFER`"* — a destination for the money. **This application
does not hold the customer's bank details and must not guess them.** A guessed
or blank destination field is worse than an absent one, because it is sent *as*
the destination. `tests/unit/dlocal-refunds.test.ts` asserts no key matching
`/beneficiary|bank|document|holder/i` appears in the body, so this stays true
if the builder is edited later.

The operational consequence, quoted from `archived-refunds.txt`: if those
fields are missing or invalid, **dLocal emails the buyer to collect them**. A
refund is therefore not necessarily instant, and `RefundForm` says so in as
many words.

### The id swap on `GET /orders/refunds/{order_refund_id}`

This endpoint is the recovery path when `POST /refunds` never came back, and it
reverses the meaning of two fields. From the spec's own response schemas:

| Endpoint | `id` is | dLocal's refund id is |
| --- | --- | --- |
| `POST /refunds`, `GET /refunds/{refund_id}` | dLocal's refund id | `id` |
| `GET /orders/refunds/{order_refund_id}` | **our** `order_refund_id` | **`refund_id`** |

`snapshotFromRefund` and `snapshotFromOrderRefund` exist to normalise exactly
this, and `tests/unit/dlocal-refunds.test.ts` pins both directions. Reading
`id` from this endpoint as though it were dLocal's identifier would write our
own key into `provider_refund_id` and make every later lookup fail.

### Statuses

Only one refund status is quoted anywhere in the sources. `archived-refunds.txt`
shows a notification body carrying `"status": "SUCCESS"`, `"status_code": 200`,
`"status_detail": "The refund was paid."`, and the narrative says *"If a refund
is pending…"*, which establishes `PENDING` as a state without quoting its
string.

| Status | Source | Treated as |
| --- | --- | --- |
| `SUCCESS` | quoted verbatim | money returned |
| `PENDING` | described, string not quoted | still open |
| `REJECTED` | **not verified for refunds** | failed |
| `CANCELLED` | **not verified for refunds** | failed |
| anything else | — | `unknown` — still open, and surfaced |

`REJECTED` and `CANCELLED` are carried over from the **payment** status table
in `archived-payment-status-codes.txt` (`PENDING` 100, `PAID` 200, `REJECTED`
300, `CANCELLED` 400, `AUTHORIZED` 600, `VERIFIED` 700). That is an inference,
not a quotation, and a weak one: the refund vocabulary demonstrably differs
from the payment vocabulary at the one point where both are known — a refund
says `SUCCESS` where a payment says `PAID`, on the same status code 200. The
authoritative page is `docs.dlocal.com/reference/refund-status-codes`, which
returns 403 to automated clients and is not in the Internet Archive.

**This is safe to leave unresolved** because of the direction the ambiguity
fails in. `classifyRefundStatus` branches on the status string alone and
returns `unknown` for anything it was not written for; `unknown` leaves the
refund open and counts it as unresolved in the sweep, which puts it in front of
an operator. If dLocal's real word for a failed refund turns out to be `FAILED`
or `ERROR`, the effect is a refund that stays PENDING until a human looks — not
a refund wrongly reported as paid. No status string other than `SUCCESS` can
release money or move an order to `REFUNDED`.

A numeric `status_code` table for refunds is quoted nowhere, which is why
nothing branches on the number.

### `status_code` is a string on one endpoint and a number on the others

`POST /refunds`, `GET /refunds/{refund_id}` and
`GET /orders/refunds/{order_refund_id}` all declare `status_code` as
`integer`; `GET /refunds/{refund_id}/status` declares it as `string`. The
payment endpoints return it as a string. `src/server/dlocal/fields.ts`
normalises both to a string so one column holds either, and the unit test feeds
the documented numeric `200` and asserts `'200'` comes out.

### `amount_refunded` is not used for arithmetic

The field is documented on all three responses with no statement of scope —
nothing says whether it is this refund's amount or the cumulative total against
the payment. It is recorded in the event payload as evidence and never summed.
The running total is `orders.refunded_kobo`, maintained by `settleRefund`
inside the transaction that settles each refund.

### Sandbox

`archived-make-a-test-payment.txt`: *"For certain payments, such as cash or
refunds, it is necessary to force the status."* The tool is at
`https://sandbox.dlocal.com/sandbox-tools/refunds/update-status`, distinct from
the `https://sandbox.dlocal.com` API host.

It is **not** called by any application code, and must not be — it is a manual
QA instrument for a human with sandbox credentials, and a code path that can
force a refund status is a code path that can fake one. The integration tests
mock at `dlocalCall`, the provider boundary, and never reach a network at all.

---

## 10. Still unconfirmed

Everything the payment client needs is verified. Three items remain open, and
none blocks implementation:

1. **Sandbox behaviour against real credentials.** All of the above is from
   documentation and official samples, not from a live round-trip. The
   integration is written to the documented contract; first contact with the
   sandbox is the real test, and requires merchant credentials this repository
   does not and must not contain.
2. **The refund status vocabulary beyond `SUCCESS`.** Covered in §9: the
   authoritative page is unreachable, `REJECTED` and `CANCELLED` are inferred
   from the payment table, and every unrecognised status is handled as
   `unknown` rather than guessed at. Confirming it needs one sandbox refund
   forced through `sandbox-tools/refunds/update-status`.
3. **IP allow-listing.** The supplied document notes that error `3001 invalid
   credential` can additionally require the calling IP to be allow-listed in
   the dashboard. That is a deployment step, recorded in the launch checklist.

Until `DLOCAL_X_LOGIN`, `DLOCAL_TRANS_KEY` and `DLOCAL_SECRET_KEY` are present,
the integration reports itself **not configured** and checkout offers no online
payment method — the same honesty pattern `src/lib/config.ts` already applies to
SMTP and Pinata. That is a configuration state, not a stub.
