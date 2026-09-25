-- Returning units to stock.
--
-- The lifecycle so far has three steps and covers the happy path plus
-- abandonment:
--
--   reserve_stock   checkout      reserved += n
--   commit_stock    payment paid  reserved -= n, quantity -= n
--   release_stock   expiry sweep  reserved -= n
--
-- Nothing puts units back. That was fine while the only way an order ended
-- early was the expiry sweep, which only ever fires on orders that were never
-- paid — their units are still in `reserved` and releasing the reservation is
-- the whole correction.
--
-- Staff fulfilment introduces the other case. Cancelling or accepting a return
-- on an order that was PAID happens after `commit_stock` has already converted
-- the reservation into a real decrement, so there is no reservation left to
-- release: the units came off `quantity` and have to go back on. Calling
-- `release_stock` there would be silently wrong — it would decrement `reserved`
-- (already zero, so `greatest(0, ...)` makes it a no-op) and leave the stock
-- count permanently short by the size of every cancelled order.
--
-- `track_inventory = false` rows are skipped, matching `reserve_stock` and
-- `commit_stock`: a line with no on-hand count to draw down has none to
-- restore either.
--
-- No `allow_backorder` exemption and no ceiling. Adding stock is always safe
-- against the CHECK constraints — `quantity >= 0` and `reserved <= quantity`
-- both get easier to satisfy, never harder.

CREATE OR REPLACE FUNCTION return_stock(p_inventory_id uuid, p_quantity integer)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_quantity <= 0 THEN
    RAISE EXCEPTION 'return_stock: quantity must be positive, got %', p_quantity;
  END IF;

  UPDATE inventory
     SET quantity = quantity + p_quantity,
         updated_at = now()
   WHERE id = p_inventory_id
     AND track_inventory = true;
END;
$$;
