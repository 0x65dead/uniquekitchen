-- Marketplace product cards aggregate historical sold quantities by product.
-- Keep this lookup indexed as the catalogue becomes larger.
CREATE INDEX IF NOT EXISTS order_items_product_idx ON order_items(product_id);
