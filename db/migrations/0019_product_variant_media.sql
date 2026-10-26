-- Variant-specific product imagery.
--
-- Existing product_media remains the product gallery. This join lets a merchant
-- explicitly associate an existing public image with a sellable variant without
-- assuming that gallery order corresponds to color/design order. No existing
-- media or variant rows are rewritten; this migration is additive and is NOT
-- run automatically by this change.

CREATE TABLE IF NOT EXISTS product_variant_media (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  media_id   uuid NOT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
  position   integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_variant_media_unique UNIQUE (variant_id, media_id)
);

CREATE INDEX IF NOT EXISTS product_variant_media_variant_idx
  ON product_variant_media (variant_id, position, created_at);

COMMENT ON TABLE product_variant_media IS
  'Optional public images for a specific product variant. Product-level product_media remains unchanged; only explicitly linked variant media overrides the gallery lead image.';
