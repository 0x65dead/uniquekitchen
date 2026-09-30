-- Catalogue management: generated identifiers and per-product delivery.
--
-- Two gaps in the admin catalogue are schema gaps, not UI gaps, and this
-- migration closes them. Nothing here alters an existing table's columns or
-- constraints, and nothing here deletes a row.
--
-- 1. SKUS WERE TYPED BY HAND.
--
-- `products.sku` is UNIQUE NOT NULL and the only thing filling it was an admin
-- typing into a text box. Two admins creating a product in the same minute
-- raced for the same number and the loser got a 23505 out of an uncaught
-- INSERT. The fix is the same one `order_number` already uses: a counter table
-- and an allocator function, so the number is handed out by the database under
-- a row lock rather than guessed by a client.
--
-- `SELECT max(sku) + 1` is specifically what this avoids. Two sessions reading
-- the same max both write the same SKU, and no amount of retrying makes that
-- correct — the read and the write have to be one atomic step. The upsert below
-- is that step: the ON CONFLICT branch takes a row lock on the prefix, so the
-- second session blocks until the first commits and then increments the value
-- the first actually wrote.
--
-- The counter is seeded from the SKUs already in `products` rather than from a
-- hard-coded list of prefixes, for two reasons. It cannot drift from reality,
-- and it picks up prefixes the taxonomy no longer mentions — the live data has
-- a `UK-POT-0001` that predates the eleven departments and would otherwise be
-- the one collision this table exists to prevent.
--
-- Numbers are never reissued. The counter only ever moves up, so deleting
-- UK-FUR-0004 does not free UK-FUR-0004: a returning customer quoting an old
-- SKU can never be shown a different product than the one they meant.
--
-- 2. DELIVERY COULD NOT EXPRESS HOURS.
--
-- `delivery_zones` groups states into zones and stores durations as whole days
-- (`min_days`, `max_days`). Kano to Katsina is a two-to-three *hour* run, and
-- the only way to say that in whole days is to say zero, which reads as "not
-- delivered" rather than "same morning". The live data already shows someone
-- trying: there are two `Katsina` zone rows, one of them 0-1 days.
--
-- `product_delivery_options` stores duration in MINUTES, which is the unit
-- every other duration in this schema would need to degrade to anyway. Hours
-- and days are presentation: the UI offers whichever reads better and converts
-- on the way in. A string like '2-3 hours' is never the stored value, because
-- you cannot compare, sum or sort it.
--
-- MIGRATION STRATEGY FOR min_days/max_days. `delivery_zones` is not touched
-- and stays authoritative as the global fallback; the table below is an opt-in
-- per-product override, so every one of the 55 existing products keeps exactly
-- the delivery it has today and this migration changes no customer-visible
-- quote. Backfilling zone rows into per-product rows is deliberately NOT done
-- here: state-to-zone is currently ambiguous (Katsina resolves to three
-- different zones, with different durations, order-dependent), and expanding
-- that across products would bake today's ambiguity into thousands of rows
-- that then have to be unpicked by hand. When a product is given per-state
-- delivery it is given it explicitly, by an admin, one state at a time or via
-- the bulk tool. The conversion, where a zone value is used as the starting
-- point, is minutes = days * 1440.

-- ---------------------------------------------------------------- SKUs --

CREATE TABLE IF NOT EXISTS product_sku_sequences (
  prefix     text PRIMARY KEY,
  last_value integer NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE product_sku_sequences IS
  'One row per SKU prefix. Incremented under a row lock by allocate_product_sku(); never decremented, so a retired SKU is never reissued.';

-- Seed from the SKUs that exist, so the first generated number is above every
-- number already in use. GREATEST keeps this safe to re-run: it can raise the
-- counter to match new data but can never lower it below a value already
-- handed out.
INSERT INTO product_sku_sequences (prefix, last_value)
SELECT
  split_part(sku, '-', 2) AS prefix,
  max((regexp_replace(split_part(sku, '-', 3), '\D', '', 'g'))::integer) AS last_value
FROM products
WHERE sku ~ '^UK-[A-Z]{2,4}-[0-9]+$'
GROUP BY split_part(sku, '-', 2)
ON CONFLICT (prefix) DO UPDATE
  SET last_value = GREATEST(product_sku_sequences.last_value, EXCLUDED.last_value),
      updated_at = now();

CREATE OR REPLACE FUNCTION allocate_product_sku(p_prefix text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  v_next integer;
BEGIN
  -- Reject anything that is not a department code before it reaches the
  -- counter, so a bad caller cannot create junk prefixes that then look
  -- authoritative to the next reader of this table.
  IF p_prefix IS NULL OR p_prefix !~ '^[A-Z]{2,4}$' THEN
    RAISE EXCEPTION 'allocate_product_sku: invalid prefix %', p_prefix
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  INSERT INTO product_sku_sequences (prefix, last_value)
  VALUES (p_prefix, 1)
  ON CONFLICT (prefix)
  DO UPDATE SET last_value = product_sku_sequences.last_value + 1,
                updated_at = now()
  RETURNING last_value INTO v_next;

  -- Four digits is the shape every existing SKU uses. Past 9999 the number
  -- simply gets wider rather than wrapping, because a wider SKU is a cosmetic
  -- problem and a reused SKU is a correctness one.
  RETURN 'UK-' || p_prefix || '-' || lpad(v_next::text, 4, '0');
END;
$$;

COMMENT ON FUNCTION allocate_product_sku(text) IS
  'Atomically allocates the next SKU for a department prefix, e.g. UK-FUR-0006. Safe under concurrency; never reissues a number.';

-- ------------------------------------------------------------ delivery --

CREATE TABLE IF NOT EXISTS product_delivery_options (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id           uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  state                text NOT NULL,
  fee_kobo             bigint NOT NULL,
  min_duration_minutes integer NOT NULL,
  max_duration_minutes integer NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),

  -- One rule per state per product. This is the constraint the admin UI's
  -- "you have already configured that state" message is derived from, rather
  -- than a SELECT-then-INSERT that two tabs can both pass.
  CONSTRAINT product_delivery_options_unique_state UNIQUE (product_id, state),

  -- Money is kobo, non-negative, and bounded by the same ceiling the
  -- application's MAX_KOBO uses. Free delivery is 0, not NULL.
  CONSTRAINT product_delivery_fee_non_negative CHECK (fee_kobo >= 0),
  CONSTRAINT product_delivery_fee_sane CHECK (fee_kobo <= 1000000000000),

  -- A delivery takes some time, and the window cannot run backwards. These two
  -- are the reason the UI can trust what it reads back.
  CONSTRAINT product_delivery_min_positive CHECK (min_duration_minutes > 0),
  CONSTRAINT product_delivery_window_ordered CHECK (max_duration_minutes >= min_duration_minutes),
  CONSTRAINT product_delivery_max_sane CHECK (max_duration_minutes <= 525600),

  -- The authoritative list of states is NIGERIAN_STATES in src/lib/taxonomy.ts,
  -- enforced server-side by the same zod enum the address form uses. This check
  -- is the cheap backstop against an empty or obviously wrong value; it is
  -- deliberately not a 37-way IN list, which would be a second copy of that
  -- vocabulary free to drift from the first.
  CONSTRAINT product_delivery_state_shape CHECK (length(btrim(state)) BETWEEN 2 AND 60)
);

COMMENT ON TABLE product_delivery_options IS
  'Optional per-product, per-state delivery override. Absent rows mean the product falls back to delivery_zones. Durations are minutes so sub-day estimates are expressible.';
COMMENT ON COLUMN product_delivery_options.min_duration_minutes IS
  'Minutes, not days. 120 = 2 hours, 1440 = 1 day. Hours/days are a UI choice; this is the stored unit.';

CREATE INDEX IF NOT EXISTS product_delivery_options_product_idx
  ON product_delivery_options (product_id);

-- Checkout resolves a single (product, state) pair per line, so the lookup is
-- covered by the unique constraint above. This index serves the reverse
-- question the admin bulk tool asks: which products already ship to a state.
CREATE INDEX IF NOT EXISTS product_delivery_options_state_idx
  ON product_delivery_options (state);
