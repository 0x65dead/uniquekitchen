# Payments, checkout and stock — audit

Read by me directly. A sub-agent was assigned this dimension and was
OOM-killed after 50 minutes having written nothing, so this is first-hand.

**Verdict up front: this is the strongest code in the repository, and the P0
here is an absence of configuration, not a defect in the work.** I went looking
for the five ways payment integrations normally break and found four of them
already closed, deliberately, with the reasoning written down. That changes what
Phase 3 should be: not a rewrite, but switching on what exists.

---

## What I tried to break, and could not

### 1. Forging a webhook to mark an order paid — closed

`src/app/api/webhooks/dlocal/route.ts` reads the body with `request.text()` and
verifies **before** parsing. This is the bug I expected to find and did not: the
HMAC covers dLocal's exact bytes, and `JSON.parse` → `JSON.stringify` does not
round-trip (key order, `168000.00` becoming `168000`). The route comment states
this as "a hard requirement of the handler, not a preference." Correct.

`verifyNotificationSignature` (`dlocal/signature.ts:145`) uses
`timingSafeEqual` over hex-decoded Buffers with a length guard first — so hex
casing cannot cause a spurious mismatch, and the length leak is safe because a
SHA-256 digest is always 32 bytes. A failure returns **401 with no detail**:
"an attacker probing the HMAC learns nothing from us about why their forgery
failed."

The module comment notes that dLocal's *own example handler* never checks this
header, and explicitly declines to use it as the model. That is the right call.

### 2. Replaying a captured notification — closed, by the better mechanism

There is **no timestamp freshness window**, and that is correct rather than
missing. `recordPaymentEvent` inserts with
`ON CONFLICT (provider_event_id) DO NOTHING` and returns false when the event
was already recorded — "what makes a dLocal redelivery a no-op instead of a
second stock commit."

I checked the detail that decides whether this works. `notificationEventId` is:

```ts
`${payment.id}:${payment.status}:${payment.status_code ?? '-'}`
```

Status is part of the key. So a true replay collides and is dropped, while a
legitimate `PENDING → PAID` transition gets a distinct id and is applied. Had
the key been `payment.id` alone, the first notification would have won and every
real status change would have been silently discarded as a duplicate — that was
my specific worry, and it is not the case.

**A freshness window would actively break this integration.**
`docs/DLOCAL-VERIFIED.md:347` records dLocal's retry schedule: hourly for 6
hours, then every 12 hours for 4 days, to a maximum of 12 attempts, *until a 2xx
is received*. A notification legitimately arriving 4 days late must still be
honoured. Idempotency handles replay without that cost; a timestamp check would
not.

### 3. Paying ₦1 for a ₦500,000 order — closed

`recordProviderPayment` (`payments.ts:552`) compares
`koboFromDb(row.amount_kobo)` against `providerAmountToKobo(payment.amount)`.
On mismatch it records an `AMOUNT_MISMATCH` payment event, writes a
`payment.amount_mismatch` row to `audit_logs`, and **returns without applying
anything** — "Record everything, change nothing. An operator decides." The
comment frames it exactly right: a provider payload is not user input, but it is
still not our number.

### 4. Double-tap, refresh mid-flow, concurrent pay — closed

- `payments_one_live_per_order_idx`, a **partial unique index**, enforces "one
  live payment per order" in the database rather than in application logic. The
  loser of the race catches the unique violation and re-reads.
- `FOR UPDATE` is taken **on the order, not the payment**, which is the correct
  lock target for a row that may not exist yet.
- The provider HTTP call is deliberately **outside** the transaction: "holding a
  row lock across a network call to another company is how a slow provider
  becomes a database outage."
- A lost `POST /payments` response is recovered via `GET /orders/{order_id}`
  using the idempotency key chosen *before* the call — 404 means safe to resend,
  a body means it landed. Blind retry would risk charging twice.
- Retries get their own provider order id (`UK-14092026-1-R2`) so the second
  attempt cannot collide with the first, while the customer-facing number never
  changes.
- `canTransitionPayment(row.state, target) ? target : row.state` means an
  out-of-order notification cannot regress a paid payment.

### 5. Money arithmetic — clean

Integer kobo throughout. I grepped `parseFloat`, `Number(...amount`, `* 100`,
`/ 100` and `toFixed` across `payments.ts`, `pricing.ts` and `dlocal/*.ts`:
**zero hits**. No float touches a currency value.

---

## Stock reservation — and a false alarm worth recording

My first pass grepped `src/server/*.ts` for writes to `inventory.reserved` and
found **none**, which reads like a serious oversell hole. It is not. The
reservation logic lives in **Postgres functions and CHECK constraints**:

- `0003_commerce_gaps.sql:171` `SET reserved = reserved + p_quantity`
- `:193`, `:206` release with `greatest(0, reserved - p_quantity)`, explicitly
  guarding a double release from driving the column negative
- `0001_init.sql:164` `CHECK (reserved >= 0)` and
  `CHECK (allow_backorder OR reserved <= quantity)`
- `0004_reserve_untracked_stock.sql` handles the untracked-stock case where an
  on-hand quantity of 0 made the first reserved unit violate that second CHECK

That is the strongest available place for this invariant. **Recording the false
alarm deliberately:** anyone auditing only the TypeScript will conclude the
column is dead and overselling is possible. It is enforced one layer down.

`commit_stock()` returns a **shortfall**, and a non-zero shortfall writes an
`inventory.oversold` audit log and order event. The comment names the real
scenario: a slow bank transfer settling after the expiry sweep already released
its reservation. "Refusing the payment is not an option; somebody has to restock
or refund, and they cannot do either without being told." This is the mature
answer to a genuinely hard problem.

## The expiry sweeper is wired, and demonstrably ran

`expireStalePayments` is reachable four ways — an HTTP task route
(`api/tasks/expire-orders`), a CLI script (`scripts/expire-orders.ts`), an npm
script (`task:expire-orders`), and 6 integration tests.

It is driven from `orders`, not `payments`, and the comment explains why the
previous version was wrong: joining the two meant it only saw customers who got
as far as pressing Pay, so an order abandoned on the checkout page held its
reservation and "was swept by nothing at all. On this database that had already
taken a product's entire stock out of sale."

It also refuses to infer from silence: "Nothing here is expired without asking
dLocal first when there is something to ask about. A sweep is an inference from
silence, and silence is exactly what a lost notification also looks like." The
`RefreshOutcome.answered` flag exists precisely so a provider outage does not
cancel a customer's order.

**Live evidence it works:** `order_events` contains exactly 71
`ORDER_CREATED null → PENDING` and 71 `payment.expired PENDING → EXPIRED`
transitions, and `inventory.reserved` is back to 0 across all 72 rows with 0
`inventory_movements`. Every order was created, then properly expired with a
full audit trail, and no stock was left stranded. Nothing was ever committed as
a SALE because no payment ever landed — the numbers are exactly what correct
behaviour produces.

---

## Findings

### PAY-1 · P0 — no payment can complete, because dLocal is unconfigured

`handleNotification` returns **503** when `dlocalConfig().configured` is false,
and checkout reaches the payment step and stops. 71 orders, 0 with `paid_at`, 0
rows in `payments`. This is the single biggest gap in the application and none of
it is a code defect — three credential values are missing.

Not fixable by me: `DLOCAL_X_LOGIN`, `DLOCAL_TRANS_KEY`, `DLOCAL_SECRET_KEY`
from the Merchant Dashboard. Already
[NEEDS-FROM-OWNER.md](../NEEDS-FROM-OWNER.md) item 5. Names only; I have not
read and will not read any value.

Worth telling the owner plainly: the code refuses to pretend. Leave the
credentials blank and the order is still created with its real number, and the
payment step reports itself unconfigured rather than faking success.

### PAY-2 · P2 — the 404 comment contradicts dLocal's documented retry rule

A signed notification for a payment with no local row returns **404**, commented
"404 tells dLocal to stop retrying something we can never reconcile."

But `DLOCAL-VERIFIED.md:347` — the repo's own verified source — says retries
continue *until a 2xx is received*, max 12 attempts. **A 404 is not a 2xx, so it
will be retried 12 times over 4 days.** The stated intent is not achieved, and
the two comments contradict each other.

*Recommendation: fix the comment, not the status code.* 404 is the right answer,
because an unknown payment is indistinguishable from a transient database
failure, and in that case the retries are exactly what you want. The cost is
bounded log noise. Changing it to 200 would silently discard a notification that
a retry would have reconciled — the worse trade.

### PAY-3 · P3 — theoretical dedupe collision

Two notifications sharing `payment.id`, `status` and `status_code` but carrying
different meaning would collide on `provider_event_id` and the second would be
dropped. Not reachable for single-capture payins with one live payment per
order. Recorded for completeness; no action.

## Not verified — honest gaps

- The dLocal **client** (`client.ts`, 326 lines) — timeouts, retry policy and
  TLS posture on the outbound side.
- `checkout_attempts` and the rate-limit table under concurrent load.
- Whether the 6 sweeper tests pass right now. **The full test suite has not been
  run this session** — the box is OOM-killing processes and a Vitest run against
  a live database needs memory it does not currently have. Deferred, not skipped.
- Refunds: a `refunds` table exists; I have not traced whether anything writes it.
