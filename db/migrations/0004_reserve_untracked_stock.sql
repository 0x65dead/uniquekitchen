-- Correct reserve_stock for products that do not track inventory.
--
-- The original function let an untracked row through its availability guard
-- (correctly — there is no count to check against) and then incremented
-- `reserved` anyway. But `reserved_within_stock` is
--
--     CHECK (allow_backorder OR reserved <= quantity)
--
-- and an untracked row carries quantity 0, so the first unit reserved raised
-- a check violation and aborted the whole order transaction. Every product
-- sold without inventory tracking — services, made-to-stock lines, anything
-- the merchant simply always has — was unsellable.
--
-- Reserving against an untracked row is meaningless rather than merely
-- awkward: `reserved` counts units of on-hand stock spoken for, and an
-- untracked row asserts there is no on-hand count. So the fix is to leave
-- those rows alone and report success, which also matches commit_stock, which
-- already filters on track_inventory = true and would never have drawn the
-- units back down.
--
-- Backorder-friendly rows keep reserving as before; the constraint exempts
-- them, which is exactly what allowing a backorder means.

CREATE OR REPLACE FUNCTION reserve_stock(p_inventory_id uuid, p_quantity int)
RETURNS boolean AS $$
DECLARE
  v_updated integer;
BEGIN
  IF p_quantity <= 0 THEN
    RAISE EXCEPTION 'reserve_stock: quantity must be positive, got %', p_quantity;
  END IF;

  UPDATE inventory
     SET reserved = reserved + p_quantity,
         updated_at = now()
   WHERE id = p_inventory_id
     AND track_inventory = true
     AND (allow_backorder = true OR quantity - reserved >= p_quantity);

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 THEN
    RETURN true;
  END IF;

  -- Nothing was updated, which is either "not enough stock" or "not tracked".
  -- Re-read rather than assume, so that a missing inventory row still reports
  -- failure instead of silently selling something that has no stock record.
  RETURN EXISTS (
    SELECT 1 FROM inventory
     WHERE id = p_inventory_id
       AND track_inventory = false
  );
END;
$$ LANGUAGE plpgsql;
