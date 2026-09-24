-- Make a confirmed payment impossible to reject, and make the expiry sweep
-- able to see the orders that actually leak stock.
--
-- Two faults, both found by the same symptom: a product whose entire stock had
-- been reserved by abandoned checkouts and could no longer be bought.
--
-- 1. `commit_stock` decremented `quantity` with no floor, against a table
--    carrying `CHECK (quantity >= 0)`. That is safe only while the matching
--    reservation still exists. It does not, once the expiry sweep has released
--    it: a bank transfer that settles after the order expired — dLocal's
--    notification arriving on day three for a ticket raised on day one — would
--    hit the constraint, abort the transaction, and return a 500. dLocal would
--    retry for four days and every attempt would fail the same way, so the
--    money would be collected and no order would ever record it. Refusing a
--    payment the provider has confirmed is the worst outcome available to this
--    function, worse than overselling one unit, which a human can resolve.
--
--    So the decrement is floored and the function now RETURNS the shortfall —
--    the units it could not cover — which the caller records for an operator
--    instead of throwing. `RETURNS void` -> `RETURNS integer` needs a DROP;
--    CREATE OR REPLACE cannot change a return type.
--
-- 2. The sweep joined `payments`, so it only ever saw orders whose customer
--    got as far as pressing Pay. An order abandoned on the checkout page has
--    no payment row at all, holds its reservation, and was swept by nothing.
--    That is the common case, not the rare one. The index below supports the
--    order-driven query that replaces it.

DROP FUNCTION IF EXISTS commit_stock(uuid, integer);

CREATE FUNCTION commit_stock(p_inventory_id uuid, p_quantity integer)
RETURNS integer
LANGUAGE plpgsql
AS $$
DECLARE
  v_on_hand integer;
  v_tracked boolean;
BEGIN
  -- Locked because the shortfall is a read-then-write: without the lock two
  -- concurrent commits could each see the same on-hand figure and both report
  -- no oversell while between them taking more units than existed.
  SELECT quantity, track_inventory
    INTO v_on_hand, v_tracked
    FROM inventory
   WHERE id = p_inventory_id
     FOR UPDATE;

  -- An untracked line has no on-hand count to draw down and, since 0004, never
  -- took a reservation either. Nothing to do, and nothing oversold.
  IF NOT FOUND OR NOT v_tracked THEN
    RETURN 0;
  END IF;

  UPDATE inventory
     SET reserved = greatest(0, reserved - p_quantity),
         quantity = greatest(0, quantity - p_quantity),
         updated_at = now()
   WHERE id = p_inventory_id;

  RETURN greatest(0, p_quantity - v_on_hand);
END;
$$;

-- The sweep asks for live-payment-state orders older than a cutoff. Without
-- this it is a sequential scan over every order ever placed, run every few
-- minutes, forever.
CREATE INDEX IF NOT EXISTS orders_unpaid_sweep_idx
    ON orders (placed_at)
 WHERE payment_state IN ('PENDING', 'PROCESSING', 'AWAITING_TRANSFER');
