-- Unique Kitchen — operational indexes and explicit commerce constraints.
--
-- Notifications are queried by user in the account/order surfaces. The existing
-- status index serves the worker, but not the customer-facing history.
CREATE INDEX IF NOT EXISTS notifications_user_idx
  ON notifications(user_id, created_at DESC);

-- Make the catalogue's category deletion policy explicit. Categories should
-- never disappear while products still point at them.
ALTER TABLE products
  DROP CONSTRAINT IF EXISTS products_category_id_fkey;

ALTER TABLE products
  ADD CONSTRAINT products_category_id_fkey
  FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT;
