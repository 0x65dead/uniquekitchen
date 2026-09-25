-- Refunds: the money coming back.
--
-- The `refunds` table has existed since 0001 and has never had a writer, so
-- everything below is additive to an empty table in every environment. The
-- shape it was given then is close but not sufficient, for three reasons this
-- migration fixes.
--
-- 1. THE RUNNING TOTAL CANNOT LIVE IN THE STATE ENUM.
--
-- `payment_state` can say REFUNDED or PARTIALLY_REFUNDED, but a second partial
-- refund is a move from PARTIALLY_REFUNDED to PARTIALLY_REFUNDED, which
-- `canTransitionPayment` treats as an idempotent no-op. Two ₦20,000 refunds on
-- a ₦100,000 order are therefore indistinguishable from one, by design — the
-- enum is a status, not a ledger. `orders.refunded_kobo` is the ledger.
--
-- 2. RECOVERY NEEDS A KEY WE CHOSE OURSELVES.
--
-- `POST /refunds` is not retryable: if the response is lost to a timeout we do
-- not know whether the refund was created. The only safe recovery is to ask,
-- and asking requires a key dLocal will answer to. `order_refund_id` is
-- documented as "ID given by the merchant in their system" and is readable back
-- via `GET /orders/refunds/{order_refund_id}`, so it is written *before* the
-- call and is NOT NULL and UNIQUE. `provider_refund_id` stays nullable — it
-- does not exist until dLocal answers.
--
-- 3. ONE OPEN REFUND PER PAYMENT, ENFORCED BY THE DATABASE.
--
-- A double-tapped "Issue refund" is two processes, so an application-level
-- check cannot see both. The partial unique index below is what makes "one at a
-- time" true under concurrency, exactly as `payments_one_live_per_order_idx`
-- does for payment attempts.

ALTER TABLE orders
  ADD COLUMN refunded_kobo bigint NOT NULL DEFAULT 0 CHECK (refunded_kobo >= 0),
  ADD COLUMN refunded_at   timestamptz;

COMMENT ON COLUMN orders.refunded_kobo IS
  'Cumulative money returned, in kobo. Deliberately absent from order_total_consistent: total_kobo is what the customer was charged and stays true forever.';
COMMENT ON COLUMN orders.refunded_at IS
  'When the refund became total. Null while partially refunded — there is no single moment to record.';

ALTER TABLE refunds
  ADD COLUMN order_id               uuid,
  ADD COLUMN order_refund_id        text,
  ADD COLUMN provider_status        text,
  ADD COLUMN provider_status_code   text,
  ADD COLUMN provider_status_detail text,
  ADD COLUMN settled_at             timestamptz;

-- Correct regardless of emptiness. If a row somehow exists, it gets a real
-- order_id and a synthetic key marked as such, rather than blocking the
-- NOT NULL below.
UPDATE refunds r SET order_id = p.order_id FROM payments p WHERE p.id = r.payment_id;
UPDATE refunds SET order_refund_id = 'legacy-' || id::text WHERE order_refund_id IS NULL;

ALTER TABLE refunds
  ALTER COLUMN order_id SET NOT NULL,
  ALTER COLUMN order_refund_id SET NOT NULL,
  ADD CONSTRAINT refunds_order_fk
      FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
  ADD CONSTRAINT refunds_order_refund_id_key UNIQUE (order_refund_id),
  -- `status` is OUR lifecycle, not dLocal's string. The four values are the
  -- documented refund vocabulary (PENDING, SUCCESS, REJECTED, CANCELLED), and
  -- an unrecognised provider status maps to none of them — it leaves the row
  -- PENDING rather than violating this constraint, which would 500 the webhook
  -- and put dLocal into a four-day retry loop over a status string.
  ADD CONSTRAINT refund_status_known
      CHECK (status IN ('PENDING', 'SUCCESS', 'REJECTED', 'CANCELLED'));

COMMENT ON COLUMN refunds.order_refund_id IS
  'Our key, sent as order_refund_id and written before the POST. The only safe way to recover a lost response: GET /orders/refunds/{order_refund_id}.';
COMMENT ON COLUMN refunds.provider_refund_id IS
  'dLocal''s refund id. Null until dLocal answers; a null here with a PENDING status is precisely the case the reconciler exists to resolve.';
COMMENT ON COLUMN refunds.provider_status IS
  'dLocal''s verbatim status string. Kept separate from `status` so an unknown value is recorded without being acted on.';
COMMENT ON COLUMN refunds.settled_at IS
  'When this refund reached a terminal status. Null while PENDING.';

CREATE INDEX refunds_order_idx ON refunds (order_id, created_at DESC);

-- The durable double-click guard. One refund may be in flight per payment; any
-- number may be finished. Mirrors payments_one_live_per_order_idx.
CREATE UNIQUE INDEX refunds_one_open_per_payment_idx
  ON refunds (payment_id)
  WHERE status = 'PENDING';
