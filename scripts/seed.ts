/**
 * Catalogue seeder.
 *
 *   npm run db:seed
 *
 * Idempotent: every write is an upsert keyed on a natural business key, so
 * running it twice leaves the same rows rather than a second copy of the shop.
 * Safe to re-run after editing scripts/seed-catalogue.ts.
 *
 * What it does NOT write, deliberately:
 *
 *   - No users. A seeded admin means a default password, and a default
 *     password in a commerce system is a way in. Create the first admin with
 *     scripts/create-admin.ts, which takes its credentials from the operator.
 *   - No orders, payments or reviews. Those represent money and real people;
 *     inventing them would put figures on the admin dashboard that never
 *     happened.
 *   - No settings rows. Nothing in the application reads that table yet, and
 *     seeding keys no code consumes is guesswork committed to a database.
 *   - No media. Image CIDs belong to real uploads on Pinata.
 */

import { Client } from 'pg';

import { CATEGORY_TAXONOMY, NIGERIAN_STATES, type CategorySeed } from '../src/lib/taxonomy.ts';
import { SEED_DELIVERY_ZONES, SEED_PRODUCTS, type SeedProduct } from './seed-catalogue.ts';

/** Whole naira to integer kobo, refusing anything that would round. */
function kobo(naira: number): number {
  if (!Number.isInteger(naira)) {
    throw new Error(`Seed prices must be whole naira; got ${naira}`);
  }
  return naira * 100;
}

/**
 * Checks the seed data against itself before opening a transaction.
 *
 * A product pointing at a category slug that does not exist would insert
 * against a null id; a state in no delivery zone is a checkout that cannot be
 * completed. Both are cheaper to find here than in the shop.
 */
function validate(): void {
  const slugs = new Set<string>();
  const walk = (nodes: CategorySeed[]): void => {
    for (const node of nodes) {
      slugs.add(node.slug);
      if (node.children) walk(node.children);
    }
  };
  walk(CATEGORY_TAXONOMY);

  const problems: string[] = [];

  for (const product of SEED_PRODUCTS) {
    if (!slugs.has(product.category)) {
      problems.push(`${product.sku}: unknown category "${product.category}"`);
    }
    if (product.compareAtNaira !== undefined && product.compareAtNaira <= product.naira) {
      problems.push(`${product.sku}: compare-at price is not above the price`);
    }
    if (!product.variants && product.stock === undefined && !product.requiresQuote) {
      problems.push(`${product.sku}: no variants and no stock figure`);
    }
  }

  const seenState = new Map<string, string>();
  for (const zone of SEED_DELIVERY_ZONES) {
    for (const state of zone.states) {
      if (!(NIGERIAN_STATES as readonly string[]).includes(state)) {
        problems.push(`zone "${zone.name}": "${state}" is not a Nigerian state`);
      }
      const already = seenState.get(state);
      if (already) problems.push(`"${state}" is in both "${already}" and "${zone.name}"`);
      seenState.set(state, zone.name);
    }
  }
  for (const state of NIGERIAN_STATES) {
    if (!seenState.has(state)) problems.push(`"${state}" is in no delivery zone`);
  }

  if (problems.length) {
    throw new Error(`Seed data is inconsistent:\n  - ${problems.join('\n  - ')}`);
  }
}

async function seedCategories(client: Client): Promise<Map<string, string>> {
  const ids = new Map<string, string>();

  const insert = async (node: CategorySeed, parentId: string | null, position: number) => {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO categories (parent_id, name, slug, description, position, is_active)
            VALUES ($1, $2, $3, $4, $5, true)
       ON CONFLICT (slug) DO UPDATE
               SET parent_id   = EXCLUDED.parent_id,
                   name        = EXCLUDED.name,
                   description = EXCLUDED.description,
                   position    = EXCLUDED.position,
                   is_active   = true
         RETURNING id`,
      [parentId, node.name, node.slug, node.description, position],
    );
    const id = rows[0]!.id;
    ids.set(node.slug, id);

    let childPosition = 0;
    for (const child of node.children ?? []) {
      await insert(child, id, childPosition);
      childPosition += 1;
    }
  };

  let position = 0;
  for (const department of CATEGORY_TAXONOMY) {
    await insert(department, null, position);
    position += 1;
  }

  return ids;
}

async function seedDeliveryZones(client: Client): Promise<number> {
  for (const zone of SEED_DELIVERY_ZONES) {
    // delivery_zones has no unique key on name, so match before writing rather
    // than inventing a constraint this seeder happens to want.
    const { rows } = await client.query<{ id: string }>(
      'SELECT id FROM delivery_zones WHERE name = $1',
      [zone.name],
    );

    const fields = [
      zone.states,
      kobo(zone.feeNaira),
      zone.freeAboveNaira === null ? null : kobo(zone.freeAboveNaira),
      zone.minDays,
      zone.maxDays,
      zone.supportsPickup,
    ];

    if (rows[0]) {
      await client.query(
        `UPDATE delivery_zones
            SET states = $1, fee_kobo = $2, free_above_kobo = $3,
                min_days = $4, max_days = $5, supports_pickup = $6, is_active = true
          WHERE id = $7`,
        [...fields, rows[0].id],
      );
    } else {
      await client.query(
        `INSERT INTO delivery_zones
           (states, fee_kobo, free_above_kobo, min_days, max_days, supports_pickup, name, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)`,
        [...fields, zone.name],
      );
    }
  }
  return SEED_DELIVERY_ZONES.length;
}

async function seedProduct(
  client: Client,
  product: SeedProduct,
  categoryId: string,
): Promise<void> {
  const { rows } = await client.query<{ id: string }>(
    `INSERT INTO products
       (sku, name, slug, category_id, description, specifications, price_kobo, compare_at_kobo,
        currency, status, is_featured, is_bestseller, is_new_arrival, requires_quote,
        weight_grams, dimensions, tags, seo_title, seo_description, shipping_info, return_info,
        published_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8,
             'NGN', 'PUBLISHED', $9, $10, $11, $12,
             $13, $14::jsonb, $15::text[], $16, $17, $18, $19,
             now())
     ON CONFLICT (sku) DO UPDATE
        SET name           = EXCLUDED.name,
            slug           = EXCLUDED.slug,
            category_id    = EXCLUDED.category_id,
            description    = EXCLUDED.description,
            specifications = EXCLUDED.specifications,
            price_kobo     = EXCLUDED.price_kobo,
            compare_at_kobo = EXCLUDED.compare_at_kobo,
            status         = 'PUBLISHED',
            is_featured    = EXCLUDED.is_featured,
            is_bestseller  = EXCLUDED.is_bestseller,
            is_new_arrival = EXCLUDED.is_new_arrival,
            requires_quote = EXCLUDED.requires_quote,
            weight_grams   = EXCLUDED.weight_grams,
            dimensions     = EXCLUDED.dimensions,
            tags           = EXCLUDED.tags,
            seo_title      = EXCLUDED.seo_title,
            seo_description = EXCLUDED.seo_description,
            shipping_info  = EXCLUDED.shipping_info,
            return_info    = EXCLUDED.return_info,
            published_at   = COALESCE(products.published_at, now()),
            updated_at     = now()
      RETURNING id`,
    [
      product.sku,
      product.name,
      product.slug,
      categoryId,
      product.description,
      JSON.stringify(product.specifications ?? {}),
      kobo(product.naira),
      product.compareAtNaira === undefined ? null : kobo(product.compareAtNaira),
      product.featured ?? false,
      product.bestseller ?? false,
      product.newArrival ?? false,
      product.requiresQuote ?? false,
      product.weightGrams ?? null,
      product.dimensions ? JSON.stringify(product.dimensions) : null,
      product.tags,
      // No per-product SEO title in the seed: the page falls back to the
      // product name, which is what we would have written anyway.
      null,
      // The first paragraph, trimmed to a length a search result will show.
      product.description.split('\n\n')[0]!.slice(0, 300),
      product.shippingInfo ?? null,
      product.returnInfo ?? null,
    ],
  );

  const productId = rows[0]!.id;
  const threshold = product.lowStockThreshold ?? 5;

  if (product.variants?.length) {
    for (const variant of product.variants) {
      const { rows: variantRows } = await client.query<{ id: string }>(
        `INSERT INTO product_variants (product_id, sku, name, options, price_kobo, is_active)
              VALUES ($1, $2, $3, $4::jsonb, $5, true)
         ON CONFLICT (sku) DO UPDATE
                 SET product_id = EXCLUDED.product_id,
                     name       = EXCLUDED.name,
                     options    = EXCLUDED.options,
                     price_kobo = EXCLUDED.price_kobo,
                     is_active  = true
           RETURNING id`,
        [
          productId,
          variant.sku,
          variant.name,
          JSON.stringify(variant.options),
          variant.naira === undefined ? null : kobo(variant.naira),
        ],
      );

      await client.query(
        `INSERT INTO inventory (product_id, variant_id, quantity, low_stock_threshold, track_inventory)
              VALUES ($1, $2, $3, $4, true)
         ON CONFLICT (product_id, variant_id) WHERE variant_id IS NOT NULL
         DO UPDATE SET quantity = EXCLUDED.quantity,
                       low_stock_threshold = EXCLUDED.low_stock_threshold,
                       updated_at = now()`,
        [productId, variantRows[0]!.id, variant.stock, threshold],
      );
    }
    return;
  }

  // A made-to-measure product still needs an inventory row: `in_stock` is an
  // EXISTS over this table, so a product with no row reads as out of stock in
  // every listing. The row says track_inventory = false, which is the truth —
  // it is built to order, not counted on a shelf.
  const tracked = !(product.requiresQuote ?? false);

  await client.query(
    `INSERT INTO inventory (product_id, variant_id, quantity, low_stock_threshold, track_inventory)
          VALUES ($1, NULL, $2, $3, $4)
     ON CONFLICT (product_id) WHERE variant_id IS NULL
     DO UPDATE SET quantity = EXCLUDED.quantity,
                   low_stock_threshold = EXCLUDED.low_stock_threshold,
                   track_inventory = EXCLUDED.track_inventory,
                   updated_at = now()`,
    [productId, product.stock ?? 0, threshold, tracked],
  );
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('DATABASE_URL is not set. Copy .env.example to .env.local first.');
    process.exit(1);
  }

  validate();

  const client = new Client({ connectionString });
  await client.connect();

  try {
    await client.query('BEGIN');

    const categoryIds = await seedCategories(client);
    console.log(`  categories      ${categoryIds.size}`);

    const zones = await seedDeliveryZones(client);
    console.log(`  delivery zones  ${zones}`);

    let variants = 0;
    for (const product of SEED_PRODUCTS) {
      const categoryId = categoryIds.get(product.category);
      if (!categoryId) throw new Error(`No category id for "${product.category}"`);
      await seedProduct(client, product, categoryId);
      variants += product.variants?.length ?? 0;
    }
    console.log(`  products        ${SEED_PRODUCTS.length}`);
    console.log(`  variants        ${variants}`);

    // The seed writes SKUs directly, bypassing allocate_product_sku(), so it
    // must leave the counters where migration 0010 would have put them had
    // these products existed when it ran: above every number in use. Without
    // this the first admin-created product re-allocates a seeded SKU and the
    // insert dies on the unique constraint. GREATEST keeps a re-seed from
    // ever lowering a counter that real allocations have already advanced.
    await client.query(`
      INSERT INTO product_sku_sequences (prefix, last_value)
      SELECT
        split_part(sku, '-', 2) AS prefix,
        max((regexp_replace(split_part(sku, '-', 3), '\\D', '', 'g'))::integer) AS last_value
      FROM products
      WHERE sku ~ '^UK-[A-Z]{2,4}-[0-9]+$'
      GROUP BY split_part(sku, '-', 2)
      ON CONFLICT (prefix) DO UPDATE
        SET last_value = GREATEST(product_sku_sequences.last_value, EXCLUDED.last_value),
            updated_at = now()
    `);

    await client.query('COMMIT');
    console.log('Seed complete.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
