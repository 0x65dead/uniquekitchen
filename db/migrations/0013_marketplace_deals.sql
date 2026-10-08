ALTER TABLE products
  ADD COLUMN IF NOT EXISTS deal_ends_at timestamptz;

CREATE INDEX IF NOT EXISTS products_active_deal_idx
  ON products (deal_ends_at)
  WHERE status = 'PUBLISHED' AND deal_ends_at IS NOT NULL;