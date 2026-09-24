-- Unique Kitchen — gaps found while reconciling the schema against the
-- application contracts in src/lib/validation.ts and the project brief.
--
-- Four groups of change:
--
--  1. Checkout idempotency. A double-tapped "Place order" must not mint two
--     order numbers. The reservation is taken BEFORE the number is allocated,
--     so the losing request never consumes a sequence value. See the comment on
--     checkout_attempts.
--
--  2. Kitchen enquiry fields the 8-step wizard collects but had nowhere to put:
--     timeline, appliances, state, city.
--
--  3. Media metadata the brief names explicitly: entity type/ID, alt text,
--     sort order, status. Previously alt text and ordering only existed on the
--     product_media join, so a category image or banner had no way to carry them.
--
--  4. Unpaid-order expiry, homepage banners, and a real (not fabricated) record
--     of what customers searched for.

-- ---------------------------------------------------------------------------
-- 1. Checkout idempotency
-- ---------------------------------------------------------------------------
--
-- Why a separate table rather than orders.idempotency_key:
--
--   The reservation must be taken before allocate_order_number() runs. If the
--   key lived on orders, both racing transactions would allocate a number and
--   only then collide on the unique index — burning a sequence value on the
--   loser and leaving a gap in the day's numbering.
--
--   Inserting here first means the second request blocks on this row, then
--   fails, and rolls back without ever touching order_daily_sequences.
--
--   order_id is nullable because the row is written before the order exists;
--   it is filled in later in the same transaction.

CREATE TABLE checkout_attempts (
  idempotency_key text PRIMARY KEY,
  -- Scoped to the cart owner so one customer's key cannot collide with, or be
  -- used to probe, another's order.
  owner_key       text NOT NULL,
  order_id        uuid REFERENCES orders(id) ON DELETE CASCADE,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX checkout_attempts_order_idx ON checkout_attempts(order_id);
CREATE INDEX checkout_attempts_created_idx ON checkout_attempts(created_at);

COMMENT ON TABLE checkout_attempts IS
  'Idempotency reservations for checkout. Inserted before order-number allocation so a duplicate submission cannot consume a sequence value.';

-- ---------------------------------------------------------------------------
-- 2. Kitchen enquiry — fields the wizard collects
-- ---------------------------------------------------------------------------

ALTER TABLE kitchen_requests
  ADD COLUMN timeline   text,
  ADD COLUMN appliances text[] NOT NULL DEFAULT '{}',
  ADD COLUMN state      text,
  ADD COLUMN city       text;

-- ---------------------------------------------------------------------------
-- 3. Media metadata
-- ---------------------------------------------------------------------------

CREATE TYPE media_status AS ENUM ('PENDING', 'READY', 'FAILED', 'REMOVED');

ALTER TABLE media_assets
  -- What this asset belongs to. Kept as loose text + uuid rather than a
  -- polymorphic FK because a single asset may be attached to a product, a
  -- category, a banner, a review or a kitchen enquiry, and the join tables
  -- remain the authoritative link. This pair is for provenance and for the
  -- admin media library's filters.
  ADD COLUMN entity_type text,
  ADD COLUMN entity_id   uuid,
  ADD COLUMN alt_text    text,
  ADD COLUMN sort_order  integer NOT NULL DEFAULT 0,
  ADD COLUMN status      media_status NOT NULL DEFAULT 'READY',
  -- Bytes as reported by the provider on pin, so a mismatch with size_bytes is
  -- detectable. Null until the provider confirms.
  ADD COLUMN provider_size_bytes bigint,
  ADD COLUMN provider_file_id text,
  ADD COLUMN checksum_sha256 text;

CREATE INDEX media_entity_idx ON media_assets(entity_type, entity_id, sort_order);
CREATE INDEX media_status_idx ON media_assets(status) WHERE status <> 'READY';

-- A CID is content-addressed, so the same bytes uploaded twice yield the same
-- CID. Allow that (two products may legitimately share an image) but make the
-- per-visibility pairing unique so we do not accumulate duplicate rows for the
-- identical object in the identical bucket.
CREATE UNIQUE INDEX media_cid_visibility_idx ON media_assets(cid, visibility);

COMMENT ON COLUMN media_assets.status IS
  'REMOVED means detached from the application. It does NOT imply the object was unpinned from IPFS — retention is a separate, explicit policy decision.';

-- ---------------------------------------------------------------------------
-- 4. Unpaid-order expiry, banners, search log
-- ---------------------------------------------------------------------------

-- An order created before payment (the deliberate design: the UK number exists
-- from the moment of checkout) needs a horizon after which an unpaid order is
-- swept to EXPIRED and its stock reservation released.
ALTER TABLE orders
  ADD COLUMN payment_expires_at timestamptz;

CREATE INDEX orders_payment_expiry_idx
  ON orders(payment_expires_at)
  WHERE payment_state IN ('PENDING', 'PROCESSING', 'AWAITING_TRANSFER');

CREATE TABLE banners (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL,
  subtitle    text,
  -- Public IPFS CIDs. Two so a wide desktop hero and a tall mobile hero can
  -- differ rather than being centre-cropped badly.
  image_cid   text,
  mobile_image_cid text,
  alt_text    text,
  href        text,
  cta_label   text,
  placement   text NOT NULL DEFAULT 'HOME_HERO',
  position    integer NOT NULL DEFAULT 0,
  starts_at   timestamptz,
  ends_at     timestamptz,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT banner_window_valid CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX banners_placement_idx ON banners(placement, position) WHERE is_active;

-- Real search telemetry, so the admin dashboard's "what people look for" panel
-- reports actual queries rather than invented ones. No fabricated analytics.
CREATE TABLE search_queries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  query         text NOT NULL,
  normalised    text NOT NULL,
  results_count integer NOT NULL,
  user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX search_queries_normalised_idx ON search_queries(normalised, created_at DESC);
CREATE INDEX search_queries_zero_results_idx
  ON search_queries(created_at DESC) WHERE results_count = 0;

-- ---------------------------------------------------------------------------
-- Stock reservation, released atomically
-- ---------------------------------------------------------------------------
--
-- Checkout reserves stock; payment success converts the reservation to a sale;
-- expiry or failure releases it. Doing this in SQL keeps the arithmetic under
-- the row lock, so two concurrent checkouts for the last unit cannot both
-- succeed.
--
-- Returns true when the reservation was taken, false when there is not enough
-- unreserved stock. The caller decides what to tell the customer; it never
-- guesses at availability from a stale read.

CREATE OR REPLACE FUNCTION reserve_stock(p_inventory_id uuid, p_quantity integer)
RETURNS boolean
LANGUAGE plpgsql
AS $$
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
     AND (
       track_inventory = false
       OR allow_backorder = true
       OR quantity - reserved >= p_quantity
     );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;

CREATE OR REPLACE FUNCTION release_stock(p_inventory_id uuid, p_quantity integer)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  -- greatest(...) guards against a double release driving reserved negative,
  -- which the CHECK constraint would otherwise reject and abort the webhook.
  UPDATE inventory
     SET reserved = greatest(0, reserved - p_quantity),
         updated_at = now()
   WHERE id = p_inventory_id;
END;
$$;

-- Payment confirmed: the reservation becomes a real decrement.
CREATE OR REPLACE FUNCTION commit_stock(p_inventory_id uuid, p_quantity integer)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  UPDATE inventory
     SET reserved = greatest(0, reserved - p_quantity),
         quantity = quantity - p_quantity,
         updated_at = now()
   WHERE id = p_inventory_id
     AND track_inventory = true;
END;
$$;
