# Data model and commerce integrity

Measured directly against the live database with read-only `pg` probes, plus a
read of the committed migrations. No data was modified.

**Scope.** The committed migrations `0001`–`0006` only. `schema_migrations`
shows `0007_notification_retries`, `0008_return_stock` and `0009_refund_ledger`
are already applied to the shared database, but those files are untracked —
another session's in-flight work on the payments/refunds surface. The live
database is therefore *ahead* of the committed repository, and anything those
three migrations introduce is out of scope here and not audited below.

**Shape.** 37 tables, 11 enums, 49 foreign keys, 42 CHECK constraints, 3,498
live rows.

---

## 1. What is already right, and must not be "improved"

This schema was written by someone who has been burned before. Five things are
worth stating plainly, because the temptation during a UI overhaul is to treat
the data layer as inert and refactor around it.

**Money is integer kobo, everywhere.** Every `*_kobo` column is `bigint`. There
is not one `float`, `real` or `double precision` in the schema. No rounding
drift is possible.

**The accounting identity is a database constraint, not a convention.**

```sql
CONSTRAINT total_consistent CHECK (
  total_kobo = subtotal_kobo - discount_kobo + delivery_kobo + tax_kobo)
CONSTRAINT line_total_consistent CHECK (
  line_total_kobo = unit_price_kobo * quantity)
```

An order whose arithmetic does not add up cannot be written at all. Application
code cannot produce a wrong total even by accident.

**Strike-through honesty is structural.** `CHECK (compare_at_kobo >= price_kobo)`
means a "was ₦X, now ₦Y" that is not a genuine markdown is rejected by the
database. Brief §2.9 asks for this as a rule; the schema already enforces it as
an invariant.

**Receipts cannot be falsified by catalogue edits.** `order_items` snapshots
`product_name`, `variant_name`, `sku`, `image_cid` and `unit_price_kobo`, with
the migration's own comment:

```sql
-- Snapshotted so the receipt stays truthful even if the catalogue changes.
```

That is what makes the 16 `ON DELETE SET NULL` foreign keys safe: deleting a
product blanks the *reference* on a historical order line, not the *record* of
what was bought and what it cost.

**Timestamps.** Zero naive columns. Every timestamp is `timestamp with time
zone`.

### Verified in live data, not just in DDL

Cross-table invariants that no single CHECK constraint can express:

| Check | Result |
|---|---|
| Orders where `subtotal_kobo` ≠ `sum(order_items.line_total_kobo)` | **0 of 88** |
| Orders with no line items at all | **0** |
| Inventory rows with `reserved` > `quantity` | **0 of 72** |
| Inventory rows with a negative `quantity` or `reserved` | **0** |
| Total units reserved, against 88 expired orders | **0** |

That last row is the one worth pausing on. All 88 orders in the database are
`EXPIRED`/`UNFULFILLED`, and every stock reservation they once held has been
released — total reserved is exactly zero against 893 units on hand. The expiry
sweep in `0006_expiry_and_oversell` plus `expireStalePayments` demonstrably
works. It is the only end-to-end commerce mechanism in this codebase currently
proven by production data.

---

## 2. DATA-1 · P2 — `pruneExpiredCarts` has no caller, and its comment says it does

`src/server/cart.ts:425`:

```
/**
 * Remove expired guest carts. Called by the maintenance route, not on request
 * paths — a shopper should never pay the cost of somebody else's cleanup.
 */
export async function pruneExpiredCarts(): Promise<number> {
```

There is no maintenance route. Searching `src/`, `scripts/` and `package.json`
for `pruneExpiredCarts` returns exactly one hit: the definition itself. The
three task entry points that do exist are

| Route / script | Calls |
|---|---|
| `api/tasks/expire-orders` | `expireStalePayments` |
| `api/tasks/reconcile-refunds` | `reconcilePendingRefunds` |
| `api/tasks/send-emails` | `deliverPending` |

None touches carts. **No cart is ever deleted by anything.**

Nothing has been missed *yet*: all 1,594 carts carry an `expires_at`, and none
has passed it — the earliest falls due **2026-10-18** (30 days after creation,
per `CART_TTL_DAYS`). The reasoning, the TTL and the delete statement are all
correct and all present. Only the call is missing, so the table grows
monotonically from 18 October onward.

This is the same defect class as PAY-2 on the payments surface: a comment that
documents a caller nobody wrote. Both are cheap to fix and both mislead the next
reader into believing a job is scheduled when it is not.

**Fix:** add a `api/tasks/prune-carts` route mirroring the existing three (they
share an identical `tasksConfig().secret` guard), and a `task:prune-carts`
script line. No logic to write — `pruneExpiredCarts` is complete.

## 3. DATA-2 · P2 — a *rejected* add-to-cart leaves a permanent empty cart row

**1,582 of 1,594 carts (99.2%) contain no items.** All 1,594 are anonymous
(`user_id IS NULL`). Completed checkouts explain at most 88 of them. The
mechanism for the rest is in `addToCart`:

```
272:  const cartId = await getOrCreateCartId(owner);   // ← row committed here
...
285:    return { ok: false, message: 'That item is out of stock' };
289:      ok: false,                                   // "Only N available"
299:    return { ok: false, message: 'For more than 99 units …' };
```

The two guards that reject an item *before* line 272 — unavailable, and
made-to-order — are correctly placed and create nothing. The three below it are
not. `addToCart` runs no transaction (`query`/`queryMaybe`, both autocommit), so
by the time any of those three returns `ok: false`, the cart row is already
committed and there is nothing to roll back.

So every shopper who taps "Add to basket" on a sold-out item gets a correct
error message and an orphan database row that outlives their visit by 30 days.
With DATA-1 unfixed, it outlives it permanently.

**Fix:** move line 272 below the `desired > 99` guard. The `existing` lookup at
274 needs `cartId`, so it moves with it — and `findCartId` already returns
`null` for a shopper with no cart, which makes `existing` null and `desired`
fall back to `input.quantity`. One block relocated, no behaviour change on the
success path. Worth a unit test asserting a rejected add creates no cart.

## 4. DATA-3 · P3 — checkout empties the cart but keeps the row

`src/server/orders.ts:531` deletes `cart_items` for the cart, not the cart. The
shopper keeps a stable cart identity across purchases, which is defensible — but
it is the second source of permanently empty rows, and it interacts with DATA-1
the same way.

Contrast `mergeGuestCart` (`cart.ts:420`), which *does* delete the guest cart row
after folding it into the user's. That path is the one that gets it right.

## 5. DATA-4 · P3 — 25 of 49 foreign keys have no index on their leading column

True, and mostly irrelevant at this size. Ranked by the row count of the
referencing table, only two sit above 100 rows:

| Child table | Column | On delete | Rows |
|---|---|---|---|
| `notifications` | `user_id` | CASCADE | **1,153** |
| `order_events` | `actor_id` | SET NULL | 176 |
| `order_items` | `product_id` / `variant_id` | SET NULL | 89 |
| `inventory` | `variant_id` | CASCADE | 72 |
| `categories` | `parent_id` | SET NULL | 61 |
| *(20 more)* | | | ≤ 12 |

An unindexed FK costs a sequential scan of the child table on every parent
`DELETE` or key `UPDATE`. With one user in the database and 54 products, that is
not a performance problem today and should not be written up as 25 defects.

The one worth adding now is `notifications(user_id)`: it is the largest table,
the fastest-growing, and `CASCADE` means the scan fires on every user deletion.

```sql
CREATE INDEX CONCURRENTLY idx_notifications_user_id ON notifications (user_id);
```

Revisit the rest when any child table passes ~10,000 rows.

## 6. DATA-5 · P3 — one foreign key relies on the implicit default

`products_category_id_fkey` is the schema's only `NO ACTION` FK, and it is
implicit — no delete action was written. The other 48 are explicit: 30 CASCADE,
16 SET NULL, 2 RESTRICT.

In PostgreSQL, `NO ACTION` and `RESTRICT` both block the delete here, so this is
a readability issue rather than a behavioural one. Making it `ON DELETE RESTRICT`
would state the intent — you may not delete a category that still has products —
in the same vocabulary as the rest of the file.

---

## 7. Observed, but not mine to fix

`notifications` holds **292 PENDING** against 861 SENT. That queue is the
expected consequence of SMTP being unconfigured (`config.ts` is explicit that
unsent mail queues rather than pretending to deliver), and both the retry
mechanism and the drain route belong to the other session's surface
(`src/server/notifications.ts`, `0007_notification_retries`). Recorded here only
so the row count is not mistaken for a data-layer defect.

Likewise all 88 orders being `EXPIRED` with `payments` at 0 rows is the already
known P0 — dLocal is unconfigured, so no payment can ever be attempted. The data
is consistent with that, not with a bug.

---

## 8. Still owed on this dimension

Nothing blocking Phase 0. Two things deliberately not attempted:

- **No load or `EXPLAIN` analysis.** Index advice above is reasoned from row
  counts and delete semantics, not from measured query plans. At 3,498 rows a
  plan would tell us nothing that survives contact with real traffic.
- **No audit of `0007`–`0009`.** Out of scope while untracked; they need a pass
  once committed, particularly `0009_refund_ledger`, which adds
  `orders.refunded_kobo` with a `>= 0` check and no upper bound against
  `total_kobo`. That may well be deliberate. It is the other session's call.
