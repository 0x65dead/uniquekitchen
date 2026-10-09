/**
 * Test-owned catalogue fixtures.
 *
 * ── Why this exists ───────────────────────────────────────────────────────
 *
 * `bad-day.spec.ts` is the progressive-enhancement gate: it buys a product with
 * variants on a throttled connection with JavaScript arriving late, which is the
 * one journey that proves the shop works before it hydrates. It needs a
 * **published, buyable product with variants** to do that.
 *
 * This shop has 54 products. 52 are archived, and the two that are published —
 * `material-lace` and `uk-pot-0001` — have no variants between them. So the
 * spec's setup failed its own precondition, four tests failed and twelve never
 * ran. The gate was dark, and had been since before the UI work started
 * (verified against the `pre-phase-1` tag: identical 4 failed, 12 did not run).
 *
 * The fix is not to publish one of the owner's archived products. It is to bring
 * a product of our own for the duration of the run and take it away again.
 *
 * ── Why it is safe to delete ──────────────────────────────────────────────
 *
 * Checked against the live schema rather than assumed:
 *
 *   - `product_variants`, `inventory`, `cart_items`, `product_media`,
 *     `product_delivery_options`, `reviews` and `wishlist_items` are all
 *     `ON DELETE CASCADE` from `products`, so one delete removes the lot.
 *   - `order_items.product_id` is **`ON DELETE SET NULL`**.
 *
 * That last one is the important one. `bad-day` really buys this product, so
 * order rows really reference it. Because the reference is nulled rather than
 * cascaded, **order history survives** — the line keeps its own snapshot of what
 * was bought and what it cost. Nothing here deletes an order or an order item,
 * which is exactly the rule the catalogue brief sets out.
 *
 * ── Why the fixture is per worker, not per project ────────────────────────
 *
 * The first version keyed the fixture on the project name, on the assumption
 * that `beforeAll` runs once per project. It does not: with `fullyParallel`,
 * Playwright distributes a file's tests across workers and runs `beforeAll` in
 * **each worker** that gets any of them. Two workers in the same project then
 * raced to insert the same SKU and one died on
 * `duplicate key value violates unique constraint "products_sku_key"`, taking
 * its tests with it.
 *
 * So the key is project **and** `parallelIndex`. Each worker creates, owns, buys
 * from and removes exactly one product, which also means no two workers contend
 * for the same stock. The global zero-rows check belongs in the global
 * teardown, because that is the only place that runs after every worker has
 * finished — a worker asserting it while a sibling is still shopping would be
 * asserting something it cannot know.
 *
 * Everything created here is prefixed `ZZE2E-`, which no real SKU uses (they are
 * all `UK-XXX-NNNN`), so a sweep can always find leftovers from a crashed run.
 */

import { Client } from 'pg';

import { loadTestEnv } from './env';

/** No real SKU looks like this, so a prefix match can never hit real stock. */
export const FIXTURE_SKU_PREFIX = 'ZZE2E-';

/** Plenty for a suite that buys one or two at a time, per project. */
const FIXTURE_STOCK = 40;

/** ₦2,500. A round, obviously-synthetic figure. */
const FIXTURE_PRICE_KOBO = 250_000;

const VARIANTS = [
  { suffix: 'S', name: 'Small', options: { size: 'S' } },
  { suffix: 'M', name: 'Medium', options: { size: 'M' } },
  { suffix: 'L', name: 'Large', options: { size: 'L' } },
];

async function connect(): Promise<Client> {
  loadTestEnv();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set; see docs/ENVIRONMENT.md.');
  const client = new Client({ connectionString });
  await client.connect();
  return client;
}

/** `desktop`, 0 → `DESKTOP0`, and nothing that is not a letter or a digit. */
function tokenFor(project: string, worker: number): string {
  const name = project.replace(/[^a-zA-Z0-9]+/g, '').toUpperCase() || 'DEFAULT';
  return `${name}${worker}`;
}

export interface VariantFixture {
  productId: string;
  slug: string;
  sku: string;
}

/**
 * Create a published, in-stock product with three active variants.
 *
 * Idempotent: an identically named leftover from a crashed run is removed first,
 * so a rerun never collides on the unique SKU or slug.
 *
 * Deliberately **not** featured, a bestseller or a new arrival. Those flags are
 * what the home page's curated rails select on, and a test fixture appearing in
 * the shop's merchandising — even for a minute — is a lie about the catalogue.
 */
export async function createVariantFixture(
  project: string,
  worker: number,
): Promise<VariantFixture> {
  const token = tokenFor(project, worker);
  const sku = `${FIXTURE_SKU_PREFIX}VAR-${token}`;
  const slug = `zz-e2e-variant-${token.toLowerCase()}`;
  const client = await connect();

  try {
    await client.query('DELETE FROM products WHERE sku = $1 OR slug = $2', [sku, slug]);

    // Any real category, so the product lists and filters like any other. The
    // taxonomy is seeded, so this is a read of existing data, not a write.
    const category = await client.query<{ id: string }>(
      `SELECT id FROM categories ORDER BY slug LIMIT 1`,
    );
    const categoryId = category.rows[0]?.id;
    if (!categoryId) throw new Error('no categories in the database to attach a fixture to');

    const product = await client.query<{ id: string }>(
      `INSERT INTO products
         (sku, name, slug, category_id, description, price_kobo, status, published_at,
          requires_quote, is_featured, is_bestseller, is_new_arrival)
       VALUES ($1, $2, $3, $4, $5, $6, 'PUBLISHED', now(), false, false, false, false)
       RETURNING id`,
      [
        sku,
        `E2E variant fixture (${token})`,
        slug,
        categoryId,
        'Created by the end-to-end suite to exercise variant purchase, and removed again afterwards.',
        FIXTURE_PRICE_KOBO,
      ],
    );
    const productId = product.rows[0]?.id;
    if (!productId) throw new Error('the fixture product was not created');

    for (const variant of VARIANTS) {
      const created = await client.query<{ id: string }>(
        `INSERT INTO product_variants (product_id, sku, name, options, is_active)
         VALUES ($1, $2, $3, $4, true)
         RETURNING id`,
        [productId, `${sku}-${variant.suffix}`, variant.name, JSON.stringify(variant.options)],
      );
      const variantId = created.rows[0]?.id;
      if (!variantId) throw new Error(`the fixture variant ${variant.suffix} was not created`);
      await client.query(
        `INSERT INTO inventory (product_id, variant_id, quantity, reserved, track_inventory, allow_backorder)
         VALUES ($1, $2, $3, 0, true, false)`,
        [productId, variantId, FIXTURE_STOCK],
      );
    }

    return { productId, slug, sku };
  } finally {
    await client.end();
  }
}

/**
 * Create `count` plain published products inside a single department.
 *
 * For the home page's rails, which only render at `MIN_RAIL_ITEMS` or more. This
 * shop publishes two products, so without a fixture the rails are permanently
 * empty and "it renders when there is data" is an untested claim. The products
 * are flagged `is_featured` and `is_new_arrival` so the curated rails fill from
 * the same set, and they all sit in one department so the per-department rail
 * fills too.
 *
 * Returned in creation order. Removed by the same prefix sweep as everything
 * else here, and — like the variant fixture — never shipped and never a real
 * product.
 */
export async function createRailFixture(
  token: string,
  count: number,
): Promise<{ departmentSlug: string; slugs: string[] }> {
  const client = await connect();
  try {
    // A top-level department, because that is the level the home rails group by.
    const department = await client.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM categories WHERE parent_id IS NULL ORDER BY slug LIMIT 1`,
    );
    const row = department.rows[0];
    if (!row) throw new Error('no top-level category to attach rail fixtures to');

    const slugs: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const sku = `${FIXTURE_SKU_PREFIX}RAIL-${token}-${index}`;
      const slug = `zz-e2e-rail-${token.toLowerCase()}-${index}`;
      await client.query('DELETE FROM products WHERE sku = $1 OR slug = $2', [sku, slug]);
      const created = await client.query<{ id: string }>(
        `INSERT INTO products
           (sku, name, slug, category_id, description, price_kobo, tags, status, published_at,
            requires_quote, is_featured, is_bestseller, is_new_arrival)
         VALUES ($1, $2, $3, $4, $5, $6, $7::text[], 'PUBLISHED', now(), false, false, false, false)
         RETURNING id`,
        [
          sku,
          `E2E rail fixture ${index + 1} (${token})`,
          slug,
          row.id,
          'Created by the end-to-end suite to verify the storefront free-delivery collection, and removed afterwards.',
          FIXTURE_PRICE_KOBO,
          ['free-delivery'],
        ],
      );
      const productId = created.rows[0]?.id;
      if (!productId) throw new Error('a rail fixture product was not created');
      await client.query(
        `INSERT INTO inventory (product_id, variant_id, quantity, reserved, track_inventory, allow_backorder)
         VALUES ($1, null, $2, 0, true, false)`,
        [productId, FIXTURE_STOCK],
      );
      slugs.push(slug);
    }

    return { departmentSlug: row.slug, slugs };
  } finally {
    await client.end();
  }
}

/**
 * Remove every rail fixture created under `token`.
 */
export async function removeRailFixture(token: string): Promise<number> {
  const client = await connect();
  try {
    const result = await client.query('DELETE FROM products WHERE sku LIKE $1', [
      `${FIXTURE_SKU_PREFIX}RAIL-${token}-%`,
    ]);
    return result.rowCount ?? 0;
  } finally {
    await client.end();
  }
}

/**
 * Remove this project's fixture, or every fixture when no project is given.
 *
 * The no-argument form is the sweep for a run that was killed before its
 * teardown — it is safe precisely because the prefix cannot match a real SKU.
 */
export async function removeFixtures(project?: string, worker?: number): Promise<number> {
  const client = await connect();
  try {
    const result =
      project !== undefined && worker !== undefined
        ? await client.query('DELETE FROM products WHERE sku = $1', [
            `${FIXTURE_SKU_PREFIX}VAR-${tokenFor(project, worker)}`,
          ])
        : await client.query('DELETE FROM products WHERE sku LIKE $1', [
            `${FIXTURE_SKU_PREFIX}%`,
          ]);
    return result.rowCount ?? 0;
  } finally {
    await client.end();
  }
}

/**
 * How many fixture rows are left anywhere in the catalogue.
 *
 * The **global** teardown asserts this is zero. Counting products, variants and
 * inventory separately rather than trusting the cascade means a cascade that
 * stops working is reported rather than assumed.
 */
export async function countFixtureRows(): Promise<{
  products: number;
  variants: number;
  inventory: number;
}> {
  const client = await connect();
  try {
    const counts = await client.query<{ products: string; variants: string; inventory: string }>(
      `SELECT
         (SELECT count(*) FROM products WHERE sku LIKE $1) AS products,
         (SELECT count(*) FROM product_variants WHERE sku LIKE $1) AS variants,
         (SELECT count(*) FROM inventory i
            WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.id = i.product_id)) AS inventory`,
      [`${FIXTURE_SKU_PREFIX}%`],
    );
    const row = counts.rows[0];
    if (!row) throw new Error('the fixture row count returned nothing');
    return {
      products: Number(row.products),
      variants: Number(row.variants),
      inventory: Number(row.inventory),
    };
  } finally {
    await client.end();
  }
}
