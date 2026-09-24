-- Payment attempts: numbering retries, and allowing only one live attempt.
--
-- A rejected card is not the end of an order. The customer tries again, and
-- each try is a separate payment at dLocal — their `order_id` is a 1:1 handle
-- on one payment (GET /orders/{order_id} returns a single payment_id), and
-- rejection code 307 is "duplicated payment", so the key we send may never be
-- reused. Attempt one sends the bare order number, `UK-23092026-1`, so the
-- ordinary case reconciles against their dashboard with no translation; later
-- attempts send `UK-23092026-1-R2`, `-R3`.
--
-- The attempt number is stored rather than parsed back out of that suffix.
-- Deriving it would mean string-matching a provider field to answer a question
-- about our own data, and would break the moment the suffix format changed.

ALTER TABLE payments
  ADD COLUMN attempt integer NOT NULL DEFAULT 1
    CONSTRAINT payment_attempt_positive CHECK (attempt > 0);

-- Two attempts cannot share a number within one order. Combined with the
-- existing unique index on provider_order_id, a duplicate provider key cannot
-- be persisted even if the code that builds it goes wrong.
CREATE UNIQUE INDEX payments_order_attempt_idx ON payments(order_id, attempt);

-- At most one attempt may be live at a time.
--
-- "Live" means the customer could still complete it: PENDING (created, not yet
-- paid), PROCESSING (in flight at the provider) and AWAITING_TRANSFER (bank
-- details issued, waiting for the money). Terminal states — PAID, FAILED,
-- CANCELLED, EXPIRED, REFUNDED, PARTIALLY_REFUNDED — are excluded, so an order
-- can accumulate any number of finished attempts.
--
-- The guarantee matters because two live payments for one order means two ways
-- to pay it, and a customer who pays both. The application reuses an existing
-- live attempt instead of opening a second, and this index is what makes that
-- true under concurrency rather than merely usually: a double-tapped "Pay now",
-- or the same order opened in two tabs, loses the race on the second insert
-- and is served the first attempt instead.
CREATE UNIQUE INDEX payments_one_live_per_order_idx
  ON payments(order_id)
  WHERE state IN ('PENDING', 'PROCESSING', 'AWAITING_TRANSFER');

COMMENT ON COLUMN payments.attempt IS
  'Which attempt at paying this order: 1, then 2 for the first retry. Drives the provider_order_id suffix.';
