-- SKU widening past 9999.
--
-- `lpad(text, 4, '0')` does not only pad — it TRUNCATES when the string is
-- longer than the requested length. `lpad('10000', 4, '0')` is '1000'.
--
-- So 0010's allocator, whose own comment promised that "past 9999 the number
-- simply gets wider rather than wrapping", did the one thing that comment ruled
-- out: the ten-thousandth product in a department was handed UK-XXX-1000, which
-- belongs to the thousandth. The UNIQUE index on products.sku then refuses the
-- insert, createProduct() retries, each retry burns another counter value and
-- produces another already-issued code, and creation for that department fails
-- permanently with IDENTIFIER_RACE. Every value at or above 10000 collides,
-- because all of them truncate back into the four-digit range.
--
-- src/lib/sku.ts got this right — String.padStart never truncates, and parseSku
-- accepts \d{4,} — so the two sides of the wire disagreed only past 9999, which
-- is exactly where no test had looked.
--
-- 0010 is already applied and its checksum is recorded in schema_migrations, so
-- it is immutable. This replaces the function forward-only. CREATE OR REPLACE
-- makes it safe to re-run, it touches no table, no row and no existing SKU, and
-- it cannot change any code already issued: values below 10000 take the same
-- branch as before and come out byte-identical.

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

  -- Four digits is the shape every existing SKU uses, and a number that no
  -- longer fits in four digits keeps all of them. A wider SKU is a cosmetic
  -- problem; a reused SKU is a correctness one, so the pad is skipped rather
  -- than allowed to cut the number down to fit.
  RETURN 'UK-' || p_prefix || '-' ||
         CASE
           WHEN length(v_next::text) >= 4 THEN v_next::text
           ELSE lpad(v_next::text, 4, '0')
         END;
END;
$$;

COMMENT ON FUNCTION allocate_product_sku(text) IS
  'Atomically allocates the next SKU for a department prefix, e.g. UK-FUR-0006. Safe under concurrency; never reissues a number; widens past UK-FUR-9999 instead of truncating.';
