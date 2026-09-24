-- Unique Kitchen — core schema (PostgreSQL)
--
-- Design notes that matter:
--  * Money is stored in kobo (integer minor units), never floating point.
--    dLocal's Nigeria reference gives NGN 2 decimals, so kobo = naira * 100.
--  * The customer-facing order number, the internal order id and the payment
--    provider's reference are three separate columns. They are never conflated.
--  * order_daily_sequences exists so an order number is allocated by an atomic
--    upsert, never by COUNT(*). See allocate_order_number() below.

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive email

-- ---------------------------------------------------------------------------
-- Identity
-- ---------------------------------------------------------------------------

CREATE TYPE user_role AS ENUM ('CUSTOMER', 'STAFF', 'ADMIN');

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          citext UNIQUE NOT NULL,
  phone          text,
  full_name      text NOT NULL,
  password_hash  text,                        -- null for OAuth-only accounts
  role           user_role NOT NULL DEFAULT 'CUSTOMER',
  email_verified_at timestamptz,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE addresses (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES users(id) ON DELETE CASCADE,
  full_name    text NOT NULL,
  phone        text NOT NULL,
  street       text NOT NULL,
  area         text,
  city         text NOT NULL,
  state        text NOT NULL,              -- Nigerian state
  postal_code  text,
  country      char(2) NOT NULL DEFAULT 'NG',
  is_default   boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX addresses_user_idx ON addresses(user_id);

-- ---------------------------------------------------------------------------
-- Catalogue
-- ---------------------------------------------------------------------------

CREATE TABLE categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id   uuid REFERENCES categories(id) ON DELETE SET NULL,
  name        text NOT NULL,
  slug        text UNIQUE NOT NULL,
  description text,
  image_cid   text,
  position    integer NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TYPE product_status AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

CREATE TABLE products (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku               text UNIQUE NOT NULL,
  name              text NOT NULL,
  slug              text UNIQUE NOT NULL,
  category_id       uuid NOT NULL REFERENCES categories(id),
  description       text,
  specifications    jsonb NOT NULL DEFAULT '{}'::jsonb,
  price_kobo        bigint NOT NULL CHECK (price_kobo >= 0),
  compare_at_kobo   bigint CHECK (compare_at_kobo IS NULL OR compare_at_kobo >= 0),
  currency          char(3) NOT NULL DEFAULT 'NGN',
  status            product_status NOT NULL DEFAULT 'DRAFT',
  is_featured       boolean NOT NULL DEFAULT false,
  is_bestseller     boolean NOT NULL DEFAULT false,
  is_new_arrival    boolean NOT NULL DEFAULT false,
  requires_quote    boolean NOT NULL DEFAULT false,  -- bespoke/large items
  weight_grams      integer,
  dimensions        jsonb,
  tags              text[] NOT NULL DEFAULT '{}',
  seo_title         text,
  seo_description   text,
  shipping_info     text,
  return_info       text,
  rating_avg        numeric(2,1) NOT NULL DEFAULT 0,
  rating_count      integer NOT NULL DEFAULT 0,
  published_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT compare_at_above_price
    CHECK (compare_at_kobo IS NULL OR compare_at_kobo >= price_kobo)
);
CREATE INDEX products_category_idx ON products(category_id) WHERE status = 'PUBLISHED';
CREATE INDEX products_status_idx   ON products(status);
CREATE INDEX products_tags_idx     ON products USING gin(tags);
-- Full-text search over name + description, used by the search endpoint.
CREATE INDEX products_search_idx ON products
  USING gin(to_tsvector('english', name || ' ' || coalesce(description, '')));
-- Trigram index gives typo tolerance on names.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX products_name_trgm_idx ON products USING gin(name gin_trgm_ops);

-- Media lives on Pinata/IPFS; the database stores the CID and metadata only.
CREATE TYPE media_visibility AS ENUM ('PUBLIC', 'PRIVATE');

CREATE TABLE media_assets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cid          text NOT NULL,
  filename     text NOT NULL,
  mime_type    text NOT NULL,
  size_bytes   bigint NOT NULL,
  visibility   media_visibility NOT NULL DEFAULT 'PUBLIC',
  width        integer,
  height       integer,
  uploaded_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_cid_idx ON media_assets(cid);

CREATE TABLE product_media (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  media_id   uuid NOT NULL REFERENCES media_assets(id) ON DELETE RESTRICT,
  alt_text   text,
  position   integer NOT NULL DEFAULT 0,
  UNIQUE (product_id, media_id)
);
CREATE INDEX product_media_product_idx ON product_media(product_id, position);

CREATE TABLE product_variants (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id       uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku              text UNIQUE NOT NULL,
  name             text NOT NULL,           -- "Matte Black / 3m"
  options          jsonb NOT NULL DEFAULT '{}'::jsonb,  -- {color, size, material}
  price_kobo       bigint CHECK (price_kobo IS NULL OR price_kobo >= 0), -- null = inherit
  compare_at_kobo  bigint,
  is_active        boolean NOT NULL DEFAULT true,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX product_variants_product_idx ON product_variants(product_id);

-- ---------------------------------------------------------------------------
-- Inventory
-- ---------------------------------------------------------------------------

CREATE TABLE inventory (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id          uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id          uuid REFERENCES product_variants(id) ON DELETE CASCADE,
  quantity            integer NOT NULL DEFAULT 0,
  reserved            integer NOT NULL DEFAULT 0,
  low_stock_threshold integer NOT NULL DEFAULT 5,
  track_inventory     boolean NOT NULL DEFAULT true,
  allow_backorder     boolean NOT NULL DEFAULT false,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  -- Stock can never go negative unless backorder is explicitly configured.
  CONSTRAINT quantity_non_negative CHECK (allow_backorder OR quantity >= 0),
  CONSTRAINT reserved_non_negative CHECK (reserved >= 0),
  CONSTRAINT reserved_within_stock CHECK (allow_backorder OR reserved <= quantity)
);
-- One inventory row per sellable unit. Two partial unique indexes because
-- NULL variant_id would otherwise defeat a plain UNIQUE constraint.
CREATE UNIQUE INDEX inventory_product_variant_idx
  ON inventory(product_id, variant_id) WHERE variant_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_product_only_idx
  ON inventory(product_id) WHERE variant_id IS NULL;

CREATE TYPE inventory_reason AS ENUM (
  'PURCHASE', 'SALE', 'RESERVATION', 'RELEASE', 'RETURN',
  'ADJUSTMENT', 'DAMAGE', 'STOCKTAKE'
);

CREATE TABLE inventory_movements (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_id uuid NOT NULL REFERENCES inventory(id) ON DELETE CASCADE,
  delta        integer NOT NULL,
  reason       inventory_reason NOT NULL,
  note         text,
  order_id     uuid,
  actor_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventory_movements_inventory_idx ON inventory_movements(inventory_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- Cart
-- ---------------------------------------------------------------------------

CREATE TABLE carts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid REFERENCES users(id) ON DELETE CASCADE,
  session_id text,                            -- guest carts
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  CONSTRAINT cart_owner CHECK (user_id IS NOT NULL OR session_id IS NOT NULL)
);
CREATE UNIQUE INDEX carts_user_idx    ON carts(user_id)    WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX carts_session_idx ON carts(session_id) WHERE session_id IS NOT NULL;

CREATE TABLE cart_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cart_id    uuid NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id uuid REFERENCES product_variants(id) ON DELETE CASCADE,
  quantity   integer NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- Deliberately no price column: prices are always resolved server-side at
  -- checkout from the catalogue. The client never supplies a price.
  --
  -- NULLS NOT DISTINCT is essential, not cosmetic. Under the default (NULLS
  -- DISTINCT) a product with no variant has variant_id NULL, every NULL is
  -- distinct, the constraint never applies, and ON CONFLICT DO UPDATE silently
  -- inserts a second row instead of incrementing the first — so adding the same
  -- item twice would produce two lines. Requires PostgreSQL 15+; we target 16.
  CONSTRAINT cart_items_unique_line
    UNIQUE NULLS NOT DISTINCT (cart_id, product_id, variant_id)
);
CREATE INDEX cart_items_cart_idx ON cart_items(cart_id);

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------

-- Payment state and fulfilment state are separate on purpose.
CREATE TYPE payment_state AS ENUM (
  'PENDING', 'PROCESSING', 'AWAITING_TRANSFER', 'PAID',
  'FAILED', 'CANCELLED', 'EXPIRED', 'REFUNDED', 'PARTIALLY_REFUNDED'
);

CREATE TYPE fulfilment_state AS ENUM (
  'UNFULFILLED', 'CONFIRMED', 'PROCESSING', 'READY_TO_SHIP',
  'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED'
);

-- Atomic daily counter. One row per calendar day per prefix.
CREATE TABLE order_daily_sequences (
  prefix     text  NOT NULL,          -- 'UK' for orders, 'KQ' for kitchen enquiries
  day        date  NOT NULL,          -- calendar day in Africa/Lagos
  last_value integer NOT NULL DEFAULT 0,
  PRIMARY KEY (prefix, day)
);

CREATE TABLE orders (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Customer-facing business identity: UK-DDMMYYYY-N. Unique at the database
  -- level, allocated atomically, never reused.
  order_number      text UNIQUE NOT NULL,
  user_id           uuid REFERENCES users(id) ON DELETE SET NULL,  -- null = guest
  guest_email       citext,
  contact_phone     text NOT NULL,
  contact_name      text NOT NULL,

  payment_state     payment_state    NOT NULL DEFAULT 'PENDING',
  fulfilment_state  fulfilment_state NOT NULL DEFAULT 'UNFULFILLED',

  currency          char(3) NOT NULL DEFAULT 'NGN',
  subtotal_kobo     bigint NOT NULL CHECK (subtotal_kobo >= 0),
  discount_kobo     bigint NOT NULL DEFAULT 0 CHECK (discount_kobo >= 0),
  delivery_kobo     bigint NOT NULL DEFAULT 0 CHECK (delivery_kobo >= 0),
  tax_kobo          bigint NOT NULL DEFAULT 0 CHECK (tax_kobo >= 0),
  total_kobo        bigint NOT NULL CHECK (total_kobo >= 0),

  promotion_id      uuid,
  promotion_code    text,

  -- Snapshot of the delivery address at time of order. Orders must not change
  -- when a customer later edits their address book.
  delivery_address  jsonb NOT NULL,
  delivery_zone_id  uuid,
  delivery_method   text,
  estimated_delivery_from date,
  estimated_delivery_to   date,
  tracking_number   text,

  -- Signed token backing the public /verify/<order_number> receipt check.
  verification_token text NOT NULL,

  notes             text,
  placed_at         timestamptz NOT NULL DEFAULT now(),
  paid_at           timestamptz,
  cancelled_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT order_total_consistent
    CHECK (total_kobo = subtotal_kobo - discount_kobo + delivery_kobo + tax_kobo),
  CONSTRAINT order_has_contact
    CHECK (user_id IS NOT NULL OR guest_email IS NOT NULL),
  -- The business order number format is enforced by the database itself.
  CONSTRAINT order_number_format
    CHECK (order_number ~ '^UK-[0-9]{8}-[1-9][0-9]*$')
);
CREATE INDEX orders_user_idx         ON orders(user_id, placed_at DESC);
CREATE INDEX orders_payment_idx      ON orders(payment_state);
CREATE INDEX orders_fulfilment_idx   ON orders(fulfilment_state);
CREATE INDEX orders_placed_idx       ON orders(placed_at DESC);

CREATE TABLE order_items (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id       uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id     uuid REFERENCES products(id) ON DELETE SET NULL,
  variant_id     uuid REFERENCES product_variants(id) ON DELETE SET NULL,
  -- Snapshotted so the receipt stays truthful even if the catalogue changes.
  product_name   text NOT NULL,
  variant_name   text,
  sku            text NOT NULL,
  image_cid      text,
  unit_price_kobo bigint NOT NULL CHECK (unit_price_kobo >= 0),
  quantity       integer NOT NULL CHECK (quantity > 0),
  line_total_kobo bigint NOT NULL CHECK (line_total_kobo >= 0),
  CONSTRAINT line_total_consistent
    CHECK (line_total_kobo = unit_price_kobo * quantity)
);
CREATE INDEX order_items_order_idx ON order_items(order_id);

CREATE TABLE order_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  event_type  text NOT NULL,          -- order.created, payment.succeeded, ...
  from_state  text,
  to_state    text,
  message     text,
  metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX order_events_order_idx ON order_events(order_id, created_at);

-- ---------------------------------------------------------------------------
-- Payments (dLocal)
-- ---------------------------------------------------------------------------

CREATE TABLE payments (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id            uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  -- dLocal's own payment id. Distinct from our order number and order id.
  provider_payment_id text UNIQUE,
  provider            text NOT NULL DEFAULT 'dlocal',
  -- What we sent as dLocal's order_id, kept for reconciliation.
  provider_order_id   text NOT NULL,
  payment_method_id   text,            -- CARD / OW / GW / IO ...
  payment_method_flow text,            -- DIRECT / REDIRECT
  amount_kobo         bigint NOT NULL CHECK (amount_kobo > 0),
  currency            char(3) NOT NULL DEFAULT 'NGN',
  state               payment_state NOT NULL DEFAULT 'PENDING',
  provider_status      text,
  provider_status_code text,
  provider_status_detail text,
  redirect_url        text,
  -- Provider-supplied bank transfer instructions. Never hard-coded by us.
  bank_transfer       jsonb,
  expires_at          timestamptz,
  environment         text NOT NULL,   -- 'sandbox' | 'production'
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_order_idx ON payments(order_id, created_at DESC);
CREATE UNIQUE INDEX payments_provider_order_idx ON payments(provider_order_id);

-- Every webhook and status transition is recorded, for audit and idempotency.
CREATE TABLE payment_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id    uuid REFERENCES payments(id) ON DELETE CASCADE,
  -- Provider's notification id. The unique constraint is what makes webhook
  -- processing idempotent: a replayed notification cannot insert twice.
  provider_event_id text UNIQUE,
  event_type    text NOT NULL,
  status        text,
  status_code   text,
  -- Raw payload minus anything sensitive. Never contains card data.
  payload       jsonb NOT NULL DEFAULT '{}'::jsonb,
  signature_verified boolean NOT NULL DEFAULT false,
  processed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_events_payment_idx ON payment_events(payment_id, created_at DESC);

CREATE TABLE refunds (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id         uuid NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  provider_refund_id text UNIQUE,
  amount_kobo        bigint NOT NULL CHECK (amount_kobo > 0),
  currency           char(3) NOT NULL DEFAULT 'NGN',
  reason             text,
  status             text NOT NULL DEFAULT 'PENDING',
  requested_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refunds_payment_idx ON refunds(payment_id);

-- ---------------------------------------------------------------------------
-- Promotions
-- ---------------------------------------------------------------------------

CREATE TYPE promotion_type AS ENUM ('PERCENTAGE', 'FIXED');

CREATE TABLE promotions (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                text UNIQUE NOT NULL,
  description         text,
  type                promotion_type NOT NULL,
  value               integer NOT NULL CHECK (value > 0),  -- percent, or kobo
  min_order_kobo      bigint NOT NULL DEFAULT 0,
  max_discount_kobo   bigint,
  applies_to_product_ids  uuid[] NOT NULL DEFAULT '{}',
  applies_to_category_ids uuid[] NOT NULL DEFAULT '{}',
  starts_at           timestamptz NOT NULL DEFAULT now(),
  ends_at             timestamptz,
  usage_limit         integer,          -- null = unlimited
  usage_limit_per_user integer,
  times_used          integer NOT NULL DEFAULT 0,
  is_active           boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT percentage_within_range
    CHECK (type <> 'PERCENTAGE' OR value <= 100),
  CONSTRAINT ends_after_starts
    CHECK (ends_at IS NULL OR ends_at > starts_at)
);

CREATE TABLE promotion_redemptions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  promotion_id uuid NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
  order_id     uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  amount_kobo  bigint NOT NULL CHECK (amount_kobo >= 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  -- A promotion can only be redeemed once per order.
  UNIQUE (promotion_id, order_id)
);
CREATE INDEX promotion_redemptions_user_idx ON promotion_redemptions(promotion_id, user_id);

-- ---------------------------------------------------------------------------
-- Delivery configuration
-- ---------------------------------------------------------------------------

CREATE TABLE delivery_zones (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 text NOT NULL,
  states               text[] NOT NULL DEFAULT '{}',
  fee_kobo             bigint NOT NULL CHECK (fee_kobo >= 0),
  free_above_kobo      bigint,
  min_days             integer NOT NULL CHECK (min_days >= 0),
  max_days             integer NOT NULL CHECK (max_days >= min_days),
  supports_pickup      boolean NOT NULL DEFAULT false,
  is_active            boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Reviews
-- ---------------------------------------------------------------------------

CREATE TYPE review_status AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TABLE reviews (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id        uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id          uuid REFERENCES orders(id) ON DELETE SET NULL,
  rating            integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title             text,
  body              text,
  -- Only set true by the server after confirming a delivered order containing
  -- this product. Never accepted from the client.
  verified_purchase boolean NOT NULL DEFAULT false,
  status            review_status NOT NULL DEFAULT 'PENDING',
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_id, user_id, order_id)
);
CREATE INDEX reviews_product_idx ON reviews(product_id, status);

CREATE TABLE review_media (
  review_id uuid NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  media_id  uuid NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  PRIMARY KEY (review_id, media_id)
);

CREATE TABLE wishlist_items (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

-- ---------------------------------------------------------------------------
-- Custom kitchen enquiries
-- ---------------------------------------------------------------------------

CREATE TYPE kitchen_status AS ENUM (
  'NEW', 'CONTACTED', 'MEASURING', 'DESIGNING', 'QUOTED', 'NEGOTIATING',
  'APPROVED', 'IN_PRODUCTION', 'INSTALLATION', 'COMPLETED', 'CANCELLED'
);

CREATE TABLE kitchen_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- KQ-DDMMYYYY-N, allocated by the same atomic sequence mechanism.
  reference       text UNIQUE NOT NULL,
  user_id         uuid REFERENCES users(id) ON DELETE SET NULL,
  contact_name    text NOT NULL,
  contact_phone   text NOT NULL,
  contact_email   citext,
  layout          text NOT NULL,          -- L_SHAPE, U_SHAPE, STRAIGHT, ISLAND, CUSTOM
  length_mm       integer CHECK (length_mm IS NULL OR length_mm > 0),
  width_mm        integer CHECK (width_mm  IS NULL OR width_mm  > 0),
  height_mm       integer CHECK (height_mm IS NULL OR height_mm > 0),
  style           text,                   -- MODERN, CLASSIC, LUXURY, MINIMAL, CUSTOM
  material        text,
  budget_min_kobo bigint CHECK (budget_min_kobo IS NULL OR budget_min_kobo >= 0),
  budget_max_kobo bigint,
  notes           text,
  status          kitchen_status NOT NULL DEFAULT 'NEW',
  assigned_to     uuid REFERENCES users(id) ON DELETE SET NULL,
  quote_kobo      bigint CHECK (quote_kobo IS NULL OR quote_kobo >= 0),
  quoted_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT kitchen_reference_format
    CHECK (reference ~ '^KQ-[0-9]{8}-[1-9][0-9]*$'),
  CONSTRAINT budget_range_valid
    CHECK (budget_max_kobo IS NULL OR budget_min_kobo IS NULL
           OR budget_max_kobo >= budget_min_kobo)
);
CREATE INDEX kitchen_requests_status_idx ON kitchen_requests(status, created_at DESC);

-- Customer-uploaded room photos/videos: stored as PRIVATE media on Pinata.
CREATE TABLE kitchen_request_media (
  kitchen_request_id uuid NOT NULL REFERENCES kitchen_requests(id) ON DELETE CASCADE,
  media_id           uuid NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  PRIMARY KEY (kitchen_request_id, media_id)
);

CREATE TABLE kitchen_request_notes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kitchen_request_id uuid NOT NULL REFERENCES kitchen_requests(id) ON DELETE CASCADE,
  author_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  body               text NOT NULL,
  created_at         timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Operations
-- ---------------------------------------------------------------------------

CREATE TABLE notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid REFERENCES users(id) ON DELETE CASCADE,
  channel     text NOT NULL,             -- EMAIL | IN_APP
  template    text NOT NULL,
  recipient   text NOT NULL,
  subject     text,
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  status      text NOT NULL DEFAULT 'PENDING',
  error       text,
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_status_idx ON notifications(status, created_at);

CREATE TABLE audit_logs (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_email text,
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   text,
  -- Diffs and context. Secrets and card data are never written here.
  metadata    jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address  inet,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_entity_idx ON audit_logs(entity_type, entity_id, created_at DESC);
CREATE INDEX audit_logs_actor_idx  ON audit_logs(actor_id, created_at DESC);

-- Business configuration the admin can edit, so rules are not hard-coded.
CREATE TABLE settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Atomic order-number allocation
-- ---------------------------------------------------------------------------
--
-- Correctness argument:
--   INSERT ... ON CONFLICT DO UPDATE takes a row lock on the (prefix, day) row.
--   Concurrent transactions serialise on that lock, each receiving a distinct
--   last_value. COUNT(*) is never used, so two checkouts racing on the same day
--   cannot observe the same count. orders.order_number additionally carries a
--   UNIQUE constraint, so even a logic error cannot persist a duplicate.
--
--   Numbers are never reused: the counter only ever increases, and a cancelled
--   or deleted order does not decrement it.
--
-- The day is computed in Africa/Lagos by the caller and passed in, so the
-- sequence rolls over at Nigerian midnight rather than UTC midnight.

CREATE OR REPLACE FUNCTION allocate_order_number(p_prefix text, p_day date)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_next integer;
BEGIN
  INSERT INTO order_daily_sequences (prefix, day, last_value)
  VALUES (p_prefix, p_day, 1)
  ON CONFLICT (prefix, day)
  DO UPDATE SET last_value = order_daily_sequences.last_value + 1
  RETURNING last_value INTO v_next;

  RETURN p_prefix || '-' || to_char(p_day, 'DDMMYYYY') || '-' || v_next::text;
END;
$$;
