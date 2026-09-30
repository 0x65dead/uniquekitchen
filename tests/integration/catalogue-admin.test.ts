/**
 * The catalogue's write path, against a real PostgreSQL database.
 *
 * The unit suite proves the schemas — what a server action will accept before
 * anything reaches a query. It cannot prove any of what this file is for,
 * because those are properties of the database and of the transactions that
 * wrap it:
 *
 *   - a product, its stock row, its delivery rules and its media links are
 *     written together or not at all;
 *   - the CHECK constraints refuse an impossible delivery window even when the
 *     zod schema is bypassed completely, which is what a raw INSERT models;
 *   - a product that something points at cannot be permanently deleted, and
 *     that decision is taken inside the deleting transaction under a row lock
 *     rather than from a flag the browser sent;
 *   - an order that already exists keeps its own copy of the name, the SKU and
 *     the price, and nothing on this path can take them away from it.
 *
 * ISOLATION. Everything is filed under a test-only department whose slug is
 * absent from `CATEGORY_SKU_PREFIX`, so products created here take the
 * documented `GEN` fallback code and no real department's counter moves. The
 * `GEN` counter does move, and never moves back — that is what a counter is —
 * and the single row it leaves behind is the honest price of testing allocation
 * against the real SQL function instead of a fake. Real departments are still
 * checked, but read-only: `listCategoryOptions` is asked what code it would
 * give Furniture, which allocates nothing.
 *
 * Every row written here is removed afterwards, and a crashed earlier run is
 * cleaned up before this one starts, so the fixtures are predictable enough to
 * assert an exact slug against.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { query, queryOne } from '@/lib/db';
import { parseSku } from '@/lib/sku';
import { CATEGORY_SKU_PREFIX, FALLBACK_SKU_PREFIX } from '@/lib/taxonomy';
import { priceLines } from '@/server/catalogue';
import {
  createProduct,
  deleteProduct,
  getAdminProduct,
  listAdminProducts,
  listCategoryOptions,
  productReferences,
  removeDeliveryRule,
  setInventoryQuantity,
  setProductStatus,
  updateProduct,
  upsertDeliveryRule,
  type CreateProductInput,
} from '@/server/catalogue-admin';
import { listProductDeliveryRules } from '@/server/product-delivery';
import { listProductMedia } from '@/server/product-media';
import type { SessionUser } from '@/server/session';

/* ------------------------------------------------------------- fixtures -- */

const TEST_EMAIL = 'zz-test-catalogue-admin@uniquekitchen.invalid';
const TEST_ROOT_SLUG = 'zz-test-department';
const TEST_CHILD_SLUG = 'zz-test-benches';
const NOT_A_PRODUCT = '00000000-0000-4000-8000-000000000001';

let actor: SessionUser;
let rootCategoryId: string;
let childCategoryId: string;

/**
 * A counter, so every product in the run gets a name of its own.
 *
 * Slugs are asserted exactly in places, and two tests sharing a name would make
 * the second one `-2` for a reason that has nothing to do with what it is
 * testing. The one test that wants a collision asks for it explicitly.
 */
let seq = 0;
function testName(label: string): string {
  seq += 1;
  return `ZZ Test ${label} ${seq}`;
}

/**
 * Removes everything this file creates.
 *
 * Runs before the suite as well as after it: if an earlier run died between its
 * INSERTs and its cleanup, the categories it left behind would collide on
 * `categories.slug` and every test here would fail on setup instead of on
 * anything meaningful.
 *
 * The order is the reference graph read backwards. Orders go before products
 * because `order_items.product_id` is ON DELETE SET NULL — deleting the product
 * first would leave a test order item pointing at nothing. Audit rows go before
 * both because `audit_logs.entity_id` is a plain text column with no foreign
 * key, so nothing would ever collect them.
 */
async function wipe(): Promise<void> {
  const products = await query<{ id: string }>(
    `SELECT p.id
       FROM products p
       JOIN categories c ON c.id = p.category_id
      WHERE c.slug LIKE 'zz-test-%'`,
  );
  const ids = products.map((row) => row.id);

  if (ids.length > 0) {
    await query(
      `DELETE FROM orders
        WHERE id IN (SELECT order_id FROM order_items WHERE product_id = ANY($1::uuid[]))`,
      [ids],
    );
    await query(
      `DELETE FROM carts
        WHERE id IN (SELECT cart_id FROM cart_items WHERE product_id = ANY($1::uuid[]))`,
      [ids],
    );
    await query(`DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])`, [ids]);
    await query(`DELETE FROM products WHERE id = ANY($1::uuid[])`, [ids]);
  }

  // After the products, because product_media.media_id is ON DELETE RESTRICT —
  // which is the behaviour that keeps a real image when its product goes.
  await query(`DELETE FROM media_assets WHERE filename LIKE 'zz-test-%'`);
  await query(`DELETE FROM categories WHERE slug LIKE 'zz-test-%'`);
  await query(`DELETE FROM audit_logs WHERE actor_email = $1`, [TEST_EMAIL]);
  await query(`DELETE FROM users WHERE email = $1`, [TEST_EMAIL]);
}

beforeAll(async () => {
  await wipe();

  const user = await queryOne<{ id: string }>(
    `INSERT INTO users (email, full_name, role, is_active, email_verified_at)
     VALUES ($1, 'ZZ Test Administrator', 'ADMIN', true, now())
     RETURNING id`,
    [TEST_EMAIL],
  );
  actor = {
    id: user.id,
    email: TEST_EMAIL,
    fullName: 'ZZ Test Administrator',
    phone: null,
    role: 'ADMIN',
    emailVerifiedAt: new Date(),
  };

  const root = await queryOne<{ id: string }>(
    `INSERT INTO categories (name, slug, is_active) VALUES ('ZZ Test Department', $1, true)
     RETURNING id`,
    [TEST_ROOT_SLUG],
  );
  rootCategoryId = root.id;

  // A leaf, so every create below also exercises the recursive walk up to the
  // department: products attach to leaves, SKUs are department-level.
  const child = await queryOne<{ id: string }>(
    `INSERT INTO categories (parent_id, name, slug, is_active) VALUES ($1, 'ZZ Test Benches', $2, true)
     RETURNING id`,
    [rootCategoryId, TEST_CHILD_SLUG],
  );
  childCategoryId = child.id;
});

afterAll(async () => {
  await wipe();
});

/** A product with nothing pointing at it: no stock, no media, no rules. */
async function create(
  overrides: Partial<CreateProductInput> = {},
): Promise<{ id: string; sku: string; slug: string }> {
  return createProduct(actor, {
    name: testName('Bench'),
    categoryId: childCategoryId,
    priceNaira: '450000',
    quantity: 0,
    status: 'DRAFT',
    ...overrides,
  });
}

async function productRow(productId: string) {
  return queryOne<{
    sku: string;
    name: string;
    slug: string;
    status: string;
    price_kobo: string;
    category_id: string;
    published_at: Date | null;
  }>(
    `SELECT sku, name, slug, status, price_kobo::text AS price_kobo, category_id, published_at
       FROM products WHERE id = $1`,
    [productId],
  );
}

async function countWhere(sql: string, params: unknown[] = []): Promise<number> {
  const row = await queryOne<{ n: number }>(`SELECT (${sql})::int AS n`, params);
  return row.n;
}

/** The actions recorded against a product, oldest first. */
async function auditActions(productId: string): Promise<string[]> {
  const rows = await query<{ action: string }>(
    `SELECT action FROM audit_logs
      WHERE entity_type = 'product' AND entity_id = $1
      ORDER BY created_at, action`,
    [productId],
  );
  return rows.map((row) => row.action);
}

async function skuCounter(prefix: string): Promise<number> {
  const row = await query<{ last_value: string }>(
    `SELECT last_value::text AS last_value FROM product_sku_sequences WHERE prefix = $1`,
    [prefix],
  );
  return row.length === 0 ? 0 : Number(row[0]!.last_value);
}

/**
 * The name of the constraint the database refused a write with.
 *
 * Used for the raw INSERTs below, which deliberately skip validation to prove
 * the table itself would still refuse. Throwing when the write *succeeds* is the
 * important half: a silently accepted bad row is the failure being tested for.
 */
async function refusedBy(run: () => Promise<unknown>): Promise<string> {
  try {
    await run();
  } catch (error) {
    const constraint = (error as { constraint?: string }).constraint;
    return constraint ?? `unnamed: ${String(error)}`;
  }
  throw new Error('expected the database to refuse this write, but it was accepted');
}

function rawDeliveryInsert(
  productId: string,
  state: string,
  feeKobo: number,
  minMinutes: number,
  maxMinutes: number,
): Promise<unknown> {
  return query(
    `INSERT INTO product_delivery_options
       (product_id, state, fee_kobo, min_duration_minutes, max_duration_minutes)
     VALUES ($1, $2, $3, $4, $5)`,
    [productId, state, feeKobo, minMinutes, maxMinutes],
  );
}

async function addToCart(productId: string): Promise<string> {
  seq += 1;
  const cart = await queryOne<{ id: string }>(
    `INSERT INTO carts (session_id) VALUES ($1) RETURNING id`,
    [`zz-test-cart-${seq}`],
  );
  await query(`INSERT INTO cart_items (cart_id, product_id, quantity) VALUES ($1, $2, 1)`, [
    cart.id,
    productId,
  ]);
  return cart.id;
}

/**
 * An order carrying one line for a product, with the snapshot columns filled in
 * exactly as checkout fills them. The order number uses a day nobody trades on.
 */
async function placeOrder(
  productId: string,
  snapshot: { name: string; sku: string },
  n: number,
): Promise<string> {
  const order = await queryOne<{ id: string }>(
    `INSERT INTO orders (order_number, user_id, contact_phone, contact_name,
                         subtotal_kobo, total_kobo, delivery_address, verification_token)
     VALUES ($1, $2, '+2348000000000', 'ZZ Test Customer',
             45000000, 45000000, '{"state": "Kano"}'::jsonb, 'zz-test-verification-token')
     RETURNING id`,
    [`UK-14012099-${n}`, actor.id],
  );
  await query(
    `INSERT INTO order_items (order_id, product_id, product_name, sku,
                              unit_price_kobo, quantity, line_total_kobo)
     VALUES ($1, $2, $3, $4, 45000000, 1, 45000000)`,
    [order.id, productId, snapshot.name, snapshot.sku],
  );
  return order.id;
}

async function makeAsset(visibility: 'PUBLIC' | 'PRIVATE', label: string): Promise<string> {
  seq += 1;
  const row = await queryOne<{ id: string }>(
    `INSERT INTO media_assets (cid, filename, mime_type, size_bytes, visibility, uploaded_by)
     VALUES ($1, $2, 'image/jpeg', 2048, $3::media_visibility, $4)
     RETURNING id`,
    [`zz-test-cid-${label}-${seq}`, `zz-test-${label}-${seq}.jpg`, visibility, actor.id],
  );
  return row.id;
}

/* ------------------------------------------------- category → department -- */

describe('category to department code', () => {
  it('gives a leaf the code of the root it hangs from, for real departments', async () => {
    // Read-only, against the live taxonomy, so this is the actual mapping the
    // brief names — and `UK-FUR-…` in particular, which the Playwright
    // workflow later reads off the screen.
    const options = await listCategoryOptions();
    const roots = await query<{ id: string; slug: string }>(
      `SELECT id, slug FROM categories WHERE parent_id IS NULL AND is_active`,
    );
    const slugOfRoot = new Map(roots.map((row) => [row.slug, row.id]));

    const furniture = slugOfRoot.get('furniture');
    expect(furniture, 'the furniture department should exist').toBeDefined();
    const furnitureOptions = options.filter((option) => option.group === 'Furniture');
    expect(furnitureOptions.length).toBeGreaterThan(0);
    for (const option of furnitureOptions) expect(option.skuPrefix).toBe('FUR');

    // Every department in the map, not just the one the workflow uses.
    for (const [slug, prefix] of Object.entries(CATEGORY_SKU_PREFIX)) {
      if (!slugOfRoot.has(slug)) continue;
      const root = options.find((option) => option.id === slugOfRoot.get(slug));
      if (root) expect(root.skuPrefix, slug).toBe(prefix);
    }
  });

  it('falls back to GEN for a department that has no code of its own', async () => {
    const options = await listCategoryOptions();
    const child = options.find((option) => option.id === childCategoryId);
    expect(child).toBeDefined();
    expect(child?.skuPrefix).toBe(FALLBACK_SKU_PREFIX);
    expect(child?.group).toBe('ZZ Test Department');
  });

  it('previews the number the next SKU will actually take', async () => {
    // What the create form shows beside the name. It has to agree with the
    // counter, or the admin is told one code and given another.
    const before = await skuCounter(FALLBACK_SKU_PREFIX);
    const option = (await listCategoryOptions()).find((row) => row.id === childCategoryId);
    expect(option?.nextNumber).toBe(before + 1);

    const created = await create();
    expect(parseSku(created.sku)).toEqual({ prefix: FALLBACK_SKU_PREFIX, value: before + 1 });
    expect(await skuCounter(FALLBACK_SKU_PREFIX)).toBe(before + 1);
  });
});

/* ----------------------------------------------------------- creation -- */

describe('createProduct', () => {
  it('writes the product, its stock, its delivery rules and its audit entry together', async () => {
    const name = testName('Dining Table');
    const created = await createProduct(actor, {
      name,
      categoryId: childCategoryId,
      priceNaira: '450000',
      quantity: 10,
      description: 'Solid oak, seats six.',
      status: 'DRAFT',
      delivery: [
        { state: 'Kano', feeKobo: 250_000, minMinutes: 120, maxMinutes: 180 },
        { state: 'Katsina', feeKobo: 400_000, minMinutes: 1440, maxMinutes: 2880 },
      ],
    });

    const row = await productRow(created.id);
    expect(row.sku).toBe(created.sku);
    expect(row.slug).toBe(created.slug);
    expect(row.status).toBe('DRAFT');
    expect(row.published_at).toBeNull();
    // Integer kobo, exactly. ₦450,000 is 45,000,000 kobo and not 44,999,999.
    expect(row.price_kobo).toBe('45000000');

    const stock = await queryOne<{ quantity: number; reserved: number; track_inventory: boolean }>(
      `SELECT quantity, reserved, track_inventory FROM inventory
        WHERE product_id = $1 AND variant_id IS NULL`,
      [created.id],
    );
    expect(stock).toEqual({ quantity: 10, reserved: 0, track_inventory: true });

    // Minutes, stored as integers. Two to three hours is expressible; '2-3
    // hours' is a sentence and is nowhere in the database.
    const rules = await listProductDeliveryRules(created.id);
    expect(rules).toEqual([
      { state: 'Kano', feeKobo: 250_000, minMinutes: 120, maxMinutes: 180 },
      { state: 'Katsina', feeKobo: 400_000, minMinutes: 1440, maxMinutes: 2880 },
    ]);

    expect(await auditActions(created.id)).toEqual(['product.created']);
    const audit = await queryOne<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM audit_logs WHERE entity_id = $1 AND action = 'product.created'`,
      [created.id],
    );
    expect(audit.metadata).toMatchObject({
      sku: created.sku,
      slug: created.slug,
      status: 'DRAFT',
      price_kobo: 45_000_000,
      opening_quantity: 10,
      delivery_states: 2,
    });
  });

  it('generates the slug from the name, normalised and URL-safe', async () => {
    const created = await createProduct(actor, {
      name: "  Ada's   Modern 6-Seater Dining Table (Oak) — ₦Special!  ",
      categoryId: childCategoryId,
      priceNaira: '1000',
      quantity: 0,
      status: 'DRAFT',
    });
    expect(created.slug).toBe('adas-modern-6-seater-dining-table-oak-special');
    expect(created.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('disambiguates a repeated name with a numeric suffix', async () => {
    const name = testName('Repeated Bench');
    const first = await createProduct(actor, {
      name,
      categoryId: childCategoryId,
      priceNaira: '1000',
      quantity: 0,
      status: 'DRAFT',
    });
    const second = await createProduct(actor, {
      name,
      categoryId: childCategoryId,
      priceNaira: '1000',
      quantity: 0,
      status: 'DRAFT',
    });
    const third = await createProduct(actor, {
      name,
      categoryId: childCategoryId,
      priceNaira: '1000',
      quantity: 0,
      status: 'DRAFT',
    });

    expect(second.slug).toBe(`${first.slug}-2`);
    expect(third.slug).toBe(`${first.slug}-3`);
    // Same name, three different products, three different codes.
    expect(new Set([first.sku, second.sku, third.sku]).size).toBe(3);
  });

  it('stamps published_at when a product is created published', async () => {
    const created = await create({ status: 'PUBLISHED' });
    const row = await productRow(created.id);
    expect(row.status).toBe('PUBLISHED');
    expect(row.published_at).toBeInstanceOf(Date);
  });

  it('refuses a category that does not exist, and writes nothing', async () => {
    const before = await countWhere(`SELECT count(*) FROM products`);
    await expect(create({ categoryId: NOT_A_PRODUCT })).rejects.toMatchObject({
      code: 'UNKNOWN_CATEGORY',
    });
    expect(await countWhere(`SELECT count(*) FROM products`)).toBe(before);
  });

  it('refuses an inactive category', async () => {
    const hidden = await queryOne<{ id: string }>(
      `INSERT INTO categories (name, slug, is_active) VALUES ('ZZ Test Retired', $1, false)
       RETURNING id`,
      ['zz-test-retired'],
    );
    await expect(create({ categoryId: hidden.id })).rejects.toMatchObject({
      code: 'INACTIVE_CATEGORY',
    });
    await query(`DELETE FROM categories WHERE id = $1`, [hidden.id]);
  });

  it('leaves no half-built product when a delivery rule fails', async () => {
    // Two rules for one state trips the UNIQUE constraint on the second INSERT,
    // after the product and its stock row are already written. If the
    // transaction were not doing its job, the admin table would show a product
    // whose delivery is half-configured and whose SKU is already spent.
    const name = testName('Doomed Bench');
    const before = await countWhere(`SELECT count(*) FROM products`);

    await expect(
      createProduct(actor, {
        name,
        categoryId: childCategoryId,
        priceNaira: '1000',
        quantity: 4,
        status: 'DRAFT',
        delivery: [
          { state: 'Kano', feeKobo: 100_000, minMinutes: 120, maxMinutes: 180 },
          { state: 'Kano', feeKobo: 200_000, minMinutes: 60, maxMinutes: 120 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'DUPLICATE_STATE' });

    expect(await countWhere(`SELECT count(*) FROM products`)).toBe(before);
    expect(await countWhere(`SELECT count(*) FROM products WHERE name = $1`, [name])).toBe(0);
    // No orphan stock row and no audit entry for something that never existed.
    expect(
      await countWhere(
        `SELECT count(*) FROM inventory i
           LEFT JOIN products p ON p.id = i.product_id WHERE p.id IS NULL`,
      ),
    ).toBe(0);
    expect(
      await countWhere(
        `SELECT count(*) FROM audit_logs WHERE actor_email = $1 AND metadata->>'slug' LIKE $2`,
        [TEST_EMAIL, '%doomed-bench%'],
      ),
    ).toBe(0);
  });

  it('attaches uploaded images in the order they were given', async () => {
    const first = await makeAsset('PUBLIC', 'front');
    const second = await makeAsset('PUBLIC', 'side');
    const created = await create({ mediaIds: [first, second] });

    const media = await listProductMedia(created.id);
    expect(media.map((item) => item.mediaId)).toEqual([first, second]);
    expect(media.map((item) => item.position)).toEqual([0, 1]);
  });

  it('will not attach a private asset, so a pasted id cannot lift someone else’s file', async () => {
    const privateAsset = await makeAsset('PRIVATE', 'passport');
    const created = await create({ mediaIds: [privateAsset] });
    expect(await listProductMedia(created.id)).toEqual([]);
  });
});

/* ------------------------------------------------------------- editing -- */

describe('updateProduct', () => {
  const edit = (name: string, overrides: Record<string, unknown> = {}) => ({
    name,
    categoryId: childCategoryId,
    priceNaira: '450000',
    status: 'DRAFT' as const,
    isFeatured: false,
    isBestseller: false,
    isNewArrival: false,
    requiresQuote: false,
    ...overrides,
  });

  it('never changes the SKU, however much else changes', async () => {
    const created = await create();
    await updateProduct(
      actor,
      created.id,
      edit(testName('Renamed Bench'), {
        priceNaira: '99000',
        categoryId: rootCategoryId,
        specifications: { Material: 'Oak' },
        tags: ['oak'],
        isFeatured: true,
      }),
    );
    const row = await productRow(created.id);
    expect(row.sku).toBe(created.sku);
  });

  it('lets a draft’s address follow its name', async () => {
    const created = await create();
    await updateProduct(actor, created.id, edit('ZZ Test Draft Renamed Bench'));
    const row = await productRow(created.id);
    expect(row.slug).toBe('zz-test-draft-renamed-bench');
    expect(row.slug).not.toBe(created.slug);
  });

  it('keeps a published product’s address when it is renamed', async () => {
    // A published slug is a URL somebody may have shared. Renaming the product
    // is a label change; moving the URL turns those links into 404s.
    const created = await create({ status: 'PUBLISHED' });
    await updateProduct(
      actor,
      created.id,
      edit('ZZ Test Published Renamed Bench', { status: 'PUBLISHED' }),
    );
    const row = await productRow(created.id);
    expect(row.slug).toBe(created.slug);
    expect(row.name).toBe('ZZ Test Published Renamed Bench');
  });

  it('keeps the address of something that was published and has since been archived', async () => {
    const created = await create({ status: 'PUBLISHED' });
    await setProductStatus(actor, created.id, 'ARCHIVED');
    await updateProduct(actor, created.id, edit('ZZ Test Once Published Bench', { status: 'ARCHIVED' }));
    expect((await productRow(created.id)).slug).toBe(created.slug);
  });

  it('records a price change as its own entry, not buried in a diff', async () => {
    const created = await create();
    await updateProduct(actor, created.id, edit(testName('Repriced Bench'), { priceNaira: '399000' }));

    expect(await auditActions(created.id)).toEqual([
      'product.created',
      'product.price_changed',
      'product.updated',
    ]);
    const entry = await queryOne<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM audit_logs WHERE entity_id = $1 AND action = 'product.price_changed'`,
      [created.id],
    );
    expect(entry.metadata).toMatchObject({
      sku: created.sku,
      from_kobo: '45000000',
      to_kobo: 39_900_000,
    });
    expect((await productRow(created.id)).price_kobo).toBe('39900000');
  });

  it('refuses an arbitrary category id on the edit path too', async () => {
    const created = await create();
    await expect(
      updateProduct(actor, created.id, edit(testName('Bench'), { categoryId: NOT_A_PRODUCT })),
    ).rejects.toMatchObject({ code: 'UNKNOWN_CATEGORY' });
  });

  it('refuses a product that does not exist', async () => {
    await expect(updateProduct(actor, NOT_A_PRODUCT, edit('ZZ Test Ghost'))).rejects.toMatchObject({
      code: 'UNKNOWN_PRODUCT',
    });
  });
});

/* ------------------------------------------------------------- status -- */

describe('setProductStatus', () => {
  it('stamps published_at the first time, and leaves it alone afterwards', async () => {
    const created = await create();
    await setProductStatus(actor, created.id, 'PUBLISHED');
    const published = await productRow(created.id);
    expect(published.published_at).toBeInstanceOf(Date);

    await setProductStatus(actor, created.id, 'ARCHIVED');
    await setProductStatus(actor, created.id, 'PUBLISHED');
    const again = await productRow(created.id);
    expect(again.published_at?.getTime()).toBe(published.published_at?.getTime());
  });

  it('makes an archived product unbuyable, in the database rather than in the UI', async () => {
    const created = await create({ status: 'PUBLISHED', quantity: 5 });

    const before = await priceLines([{ productId: created.id, variantId: null, quantity: 1 }]);
    expect(before).toHaveLength(1);
    expect(before[0]?.sku).toBe(created.sku);

    await setProductStatus(actor, created.id, 'ARCHIVED');

    // `priceLines` is the only thing that says what a cart line costs, and it
    // filters on status in SQL. No price means no line, which means nothing to
    // charge for — the customer cannot be billed for it by any route.
    expect(await priceLines([{ productId: created.id, variantId: null, quantity: 1 }])).toEqual([]);
  });

  it('keeps an archived product visible to the admin who archived it', async () => {
    const created = await create({ status: 'PUBLISHED' });
    await setProductStatus(actor, created.id, 'ARCHIVED');

    const row = (await listAdminProducts()).find((item) => item.sku === created.sku);
    expect(row?.status).toBe('ARCHIVED');
    expect((await getAdminProduct(created.id))?.status).toBe('ARCHIVED');
  });

  it('records the transition, with both ends of it', async () => {
    const created = await create();
    await setProductStatus(actor, created.id, 'PUBLISHED');
    const entry = await queryOne<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM audit_logs WHERE entity_id = $1 AND action = 'product.status_changed'`,
      [created.id],
    );
    expect(entry.metadata).toMatchObject({ sku: created.sku, from: 'DRAFT', to: 'PUBLISHED' });
  });

  it('says nothing when nothing changed', async () => {
    const created = await create();
    await setProductStatus(actor, created.id, 'DRAFT');
    expect(await auditActions(created.id)).toEqual(['product.created']);
  });

  it('refuses a product that does not exist', async () => {
    await expect(setProductStatus(actor, NOT_A_PRODUCT, 'ARCHIVED')).rejects.toMatchObject({
      code: 'UNKNOWN_PRODUCT',
    });
  });
});

/* ---------------------------------------------------------- inventory -- */

describe('setInventoryQuantity', () => {
  it('sets an absolute figure and writes the movement that explains it', async () => {
    const created = await create({ quantity: 5 });
    expect(await setInventoryQuantity(actor, created.id, 12)).toEqual({ from: 5, to: 12 });

    const stock = await queryOne<{ quantity: number }>(
      `SELECT quantity FROM inventory WHERE product_id = $1 AND variant_id IS NULL`,
      [created.id],
    );
    expect(stock.quantity).toBe(12);

    const movements = await query<{ delta: number; reason: string; note: string; actor_id: string }>(
      `SELECT m.delta, m.reason, m.note, m.actor_id
         FROM inventory_movements m JOIN inventory i ON i.id = m.inventory_id
        WHERE i.product_id = $1`,
      [created.id],
    );
    expect(movements).toHaveLength(1);
    expect(movements[0]).toMatchObject({
      delta: 7,
      reason: 'ADJUSTMENT',
      note: 'Admin set stock to 12',
      actor_id: actor.id,
    });
    expect(await auditActions(created.id)).toEqual([
      'product.created',
      'product.inventory_changed',
    ]);
  });

  it('records a reduction as a negative movement', async () => {
    const created = await create({ quantity: 20 });
    expect(await setInventoryQuantity(actor, created.id, 3)).toEqual({ from: 20, to: 3 });
    const movement = await queryOne<{ delta: number }>(
      `SELECT m.delta FROM inventory_movements m JOIN inventory i ON i.id = m.inventory_id
        WHERE i.product_id = $1`,
      [created.id],
    );
    expect(movement.delta).toBe(-17);
  });

  it('writes no movement when the figure is unchanged', async () => {
    const created = await create({ quantity: 7 });
    expect(await setInventoryQuantity(actor, created.id, 7)).toEqual({ from: 7, to: 7 });
    expect(
      await countWhere(
        `SELECT count(*) FROM inventory_movements m JOIN inventory i ON i.id = m.inventory_id
          WHERE i.product_id = $1`,
        [created.id],
      ),
    ).toBe(0);
  });

  it('refuses to write off units that are already promised to an order', async () => {
    const created = await create({ quantity: 10 });
    await query(
      `UPDATE inventory SET reserved = 4 WHERE product_id = $1 AND variant_id IS NULL`,
      [created.id],
    );

    // 3 is below the 4 held for open orders. The CHECK would refuse it as a
    // raw 23514; this refuses it as something an admin can read, and the stock
    // is left exactly where it was.
    await expect(setInventoryQuantity(actor, created.id, 3)).rejects.toMatchObject({
      code: 'STOCK_BELOW_RESERVED',
    });
    const stock = await queryOne<{ quantity: number; reserved: number }>(
      `SELECT quantity, reserved FROM inventory WHERE product_id = $1 AND variant_id IS NULL`,
      [created.id],
    );
    expect(stock).toEqual({ quantity: 10, reserved: 4 });

    // Down to exactly what is reserved is allowed: that is selling out.
    expect(await setInventoryQuantity(actor, created.id, 4)).toEqual({ from: 10, to: 4 });
  });

  it('refuses a product that does not exist', async () => {
    await expect(setInventoryQuantity(actor, NOT_A_PRODUCT, 1)).rejects.toMatchObject({
      code: 'UNKNOWN_PRODUCT',
    });
  });

  it('reports stock, reserved and available as three separate figures', async () => {
    const created = await create({ quantity: 10 });
    await query(`UPDATE inventory SET reserved = 4 WHERE product_id = $1`, [created.id]);
    const row = (await listAdminProducts()).find((item) => item.sku === created.sku);
    // The old table showed one number and the box beside it showed another,
    // which is how an admin writes off units held for an open order.
    expect(row).toMatchObject({ quantity: '10', reserved: '4', available: '6' });
  });
});

/* ----------------------------------------------------------- delivery -- */

describe('delivery rules', () => {
  it('replaces the rule for a state rather than adding a second one', async () => {
    const created = await create();
    await upsertDeliveryRule(actor, created.id, {
      state: 'Kano',
      feeKobo: 250_000,
      minMinutes: 120,
      maxMinutes: 180,
    });
    await upsertDeliveryRule(actor, created.id, {
      state: 'Kano',
      feeKobo: 300_000,
      minMinutes: 60,
      maxMinutes: 90,
    });

    const rules = await listProductDeliveryRules(created.id);
    expect(rules).toEqual([
      { state: 'Kano', feeKobo: 300_000, minMinutes: 60, maxMinutes: 90 },
    ]);
  });

  it('keeps each state separate, and returns them in a stable order', async () => {
    const created = await create();
    for (const state of ['Lagos', 'Kano', 'FCT - Abuja']) {
      await upsertDeliveryRule(actor, created.id, {
        state,
        feeKobo: 100_000,
        minMinutes: 1440,
        maxMinutes: 2880,
      });
    }
    expect((await listProductDeliveryRules(created.id)).map((rule) => rule.state)).toEqual([
      'FCT - Abuja',
      'Kano',
      'Lagos',
    ]);
  });

  it('stores a free rule as nothing to pay, not as no rule', async () => {
    const created = await create();
    await upsertDeliveryRule(actor, created.id, {
      state: 'Kano',
      feeKobo: 0,
      minMinutes: 120,
      maxMinutes: 180,
    });
    const rules = await listProductDeliveryRules(created.id);
    expect(rules[0]?.feeKobo).toBe(0);
  });

  it('removes a rule, and says nothing about one that was not there', async () => {
    const created = await create();
    await upsertDeliveryRule(actor, created.id, {
      state: 'Kano',
      feeKobo: 250_000,
      minMinutes: 120,
      maxMinutes: 180,
    });
    await removeDeliveryRule(actor, created.id, 'Kano');
    expect(await listProductDeliveryRules(created.id)).toEqual([]);

    const before = await auditActions(created.id);
    await removeDeliveryRule(actor, created.id, 'Sokoto');
    expect(await auditActions(created.id)).toEqual(before);
  });

  it('refuses a rule for a product that does not exist', async () => {
    await expect(
      upsertDeliveryRule(actor, NOT_A_PRODUCT, {
        state: 'Kano',
        feeKobo: 0,
        minMinutes: 60,
        maxMinutes: 120,
      }),
    ).rejects.toMatchObject({ code: 'UNKNOWN_PRODUCT' });
  });

  it('goes with the product when the product goes', async () => {
    const created = await create();
    await upsertDeliveryRule(actor, created.id, {
      state: 'Kano',
      feeKobo: 250_000,
      minMinutes: 120,
      maxMinutes: 180,
    });
    const removed = await deleteProduct(actor, created.id);
    expect(removed.deleted).toBe(true);
    expect(
      await countWhere(`SELECT count(*) FROM product_delivery_options WHERE product_id = $1`, [
        created.id,
      ]),
    ).toBe(0);
  });

  describe('the table refuses what the schema would have caught', () => {
    // These bypass zod entirely. The validation messages are for the admin; the
    // constraints are what is actually true about the data, and a future caller
    // that forgets to validate still cannot write a nonsense window.
    it('refuses a zero minimum', async () => {
      const created = await create();
      expect(await refusedBy(() => rawDeliveryInsert(created.id, 'Kano', 0, 0, 180))).toBe(
        'product_delivery_min_positive',
      );
    });

    it('refuses a window that runs backwards', async () => {
      const created = await create();
      expect(await refusedBy(() => rawDeliveryInsert(created.id, 'Kano', 0, 180, 120))).toBe(
        'product_delivery_window_ordered',
      );
    });

    it('refuses a window longer than a year', async () => {
      const created = await create();
      expect(await refusedBy(() => rawDeliveryInsert(created.id, 'Kano', 0, 1, 525_601))).toBe(
        'product_delivery_max_sane',
      );
    });

    it('refuses a negative fee', async () => {
      const created = await create();
      expect(await refusedBy(() => rawDeliveryInsert(created.id, 'Kano', -1, 60, 120))).toBe(
        'product_delivery_fee_non_negative',
      );
    });

    it('refuses a second rule for the same state', async () => {
      const created = await create();
      await rawDeliveryInsert(created.id, 'Kano', 0, 60, 120);
      expect(await refusedBy(() => rawDeliveryInsert(created.id, 'Kano', 0, 60, 120))).toBe(
        'product_delivery_options_unique_state',
      );
    });

    it('refuses a state that is not a state', async () => {
      const created = await create();
      expect(await refusedBy(() => rawDeliveryInsert(created.id, 'K', 0, 60, 120))).toBe(
        'product_delivery_state_shape',
      );
    });

    it('refuses a rule for a product that is not there', async () => {
      expect(await refusedBy(() => rawDeliveryInsert(NOT_A_PRODUCT, 'Kano', 0, 60, 120))).toBe(
        'product_delivery_options_product_id_fkey',
      );
    });
  });
});

/* ------------------------------------------------ references and deletion -- */

describe('productReferences', () => {
  it('finds nothing pointing at a product nobody has touched', async () => {
    const created = await create();
    const references = await productReferences(created.id);
    expect(references).toEqual({ blocking: [], cascading: [], deletable: true });
  });

  it('counts stock on the shelf as a reason not to delete', async () => {
    // Ten units in the building is a fact about the building. Deleting the
    // record of what they are does not make them go away.
    const created = await create({ quantity: 10 });
    const references = await productReferences(created.id);
    expect(references.deletable).toBe(false);
    expect(references.blocking).toContainEqual({ kind: 'stock_on_hand', count: 10 });
  });

  it('counts a live basket, an order, a review and a wishlist entry', async () => {
    const created = await create();
    await addToCart(created.id);
    await placeOrder(created.id, { name: 'ZZ Test Ordered Bench', sku: created.sku }, 11);
    await query(
      `INSERT INTO reviews (product_id, user_id, rating, body) VALUES ($1, $2, 5, 'ZZ test review')`,
      [created.id, actor.id],
    );
    await query(`INSERT INTO wishlist_items (user_id, product_id) VALUES ($1, $2)`, [
      actor.id,
      created.id,
    ]);

    const references = await productReferences(created.id);
    expect(references.deletable).toBe(false);
    const kinds = references.blocking.map((entry) => entry.kind).sort();
    expect(kinds).toEqual(['cart_items', 'order_items', 'reviews', 'wishlist_items']);
  });

  it('counts the product’s own images as something to clean up, not as a blocker', async () => {
    const created = await create({ mediaIds: [await makeAsset('PUBLIC', 'only')] });
    const references = await productReferences(created.id);
    expect(references.deletable).toBe(true);
    expect(references.cascading).toContainEqual({ kind: 'product_media', count: 1 });
  });

  it('refuses a product that does not exist', async () => {
    await expect(productReferences(NOT_A_PRODUCT)).rejects.toMatchObject({
      code: 'UNKNOWN_PRODUCT',
    });
  });
});

describe('deleteProduct', () => {
  it('deletes a product nothing points at, and keeps the record that it did', async () => {
    const created = await create();
    const result = await deleteProduct(actor, created.id);

    expect(result.deleted).toBe(true);
    expect(result.sku).toBe(created.sku);
    expect(await countWhere(`SELECT count(*) FROM products WHERE id = $1`, [created.id])).toBe(0);

    // `audit_logs.entity_id` is a plain text column with no foreign key,
    // deliberately, so the record of a deletion outlives the thing deleted.
    // Without that, the only trace of a permanent delete would be the absence
    // of a row, which is not evidence of anything.
    expect(await auditActions(created.id)).toEqual(['product.created', 'product.deleted']);
    const entry = await queryOne<{ metadata: Record<string, unknown> }>(
      `SELECT metadata FROM audit_logs WHERE entity_id = $1 AND action = 'product.deleted'`,
      [created.id],
    );
    expect(entry.metadata).toMatchObject({ sku: created.sku });
  });

  it('keeps the images when the product goes', async () => {
    const asset = await makeAsset('PUBLIC', 'kept');
    const created = await create({ mediaIds: [asset] });
    expect(await deleteProduct(actor, created.id)).toMatchObject({ deleted: true });

    // The link goes; the file does not. An image may be used elsewhere, and
    // unpinning it because one listing was deleted is not recoverable.
    expect(
      await countWhere(`SELECT count(*) FROM product_media WHERE product_id = $1`, [created.id]),
    ).toBe(0);
    expect(await countWhere(`SELECT count(*) FROM media_assets WHERE id = $1`, [asset])).toBe(1);
  });

  it('refuses to delete a product sitting in somebody’s basket, and does not empty it', async () => {
    const created = await create();
    const cartId = await addToCart(created.id);

    const result = await deleteProduct(actor, created.id);
    expect(result.deleted).toBe(false);
    expect(result.references.blocking.map((entry) => entry.kind)).toContain('cart_items');

    // `cart_items.product_id` is ON DELETE CASCADE, so the database would have
    // emptied this basket without a word. The application refuses first, which
    // is the whole reason the check is not left to the foreign key.
    expect(await countWhere(`SELECT count(*) FROM products WHERE id = $1`, [created.id])).toBe(1);
    expect(
      await countWhere(`SELECT count(*) FROM cart_items WHERE cart_id = $1`, [cartId]),
    ).toBe(1);
  });

  it('refuses to delete a product on an order, and leaves the order intact', async () => {
    const created = await create();
    const orderId = await placeOrder(
      created.id,
      { name: 'ZZ Test Historic Bench', sku: created.sku },
      12,
    );

    expect(await deleteProduct(actor, created.id)).toMatchObject({ deleted: false });

    const line = await queryOne<{
      product_id: string | null;
      product_name: string;
      sku: string;
      unit_price_kobo: string;
    }>(
      `SELECT product_id, product_name, sku, unit_price_kobo::text AS unit_price_kobo
         FROM order_items WHERE order_id = $1`,
      [orderId],
    );
    expect(line.product_id).toBe(created.id);
    expect(line.product_name).toBe('ZZ Test Historic Bench');
    expect(line.sku).toBe(created.sku);
    expect(line.unit_price_kobo).toBe('45000000');
  });

  it('leaves an order’s own copy of the details alone when the product is archived and repriced', async () => {
    // The alternative offered to the admin is "disable instead", so what
    // happens to history afterwards is the thing to be sure about.
    const created = await create({ status: 'PUBLISHED' });
    const orderId = await placeOrder(
      created.id,
      { name: 'ZZ Test Sold Bench', sku: created.sku },
      13,
    );

    await updateProduct(actor, created.id, {
      name: 'ZZ Test Renamed After Sale',
      categoryId: childCategoryId,
      priceNaira: '9000',
      status: 'ARCHIVED',
      isFeatured: false,
      isBestseller: false,
      isNewArrival: false,
      requiresQuote: false,
    });

    const line = await queryOne<{
      product_name: string;
      sku: string;
      unit_price_kobo: string;
      line_total_kobo: string;
    }>(
      `SELECT product_name, sku, unit_price_kobo::text AS unit_price_kobo,
              line_total_kobo::text AS line_total_kobo
         FROM order_items WHERE order_id = $1`,
      [orderId],
    );
    expect(line).toEqual({
      product_name: 'ZZ Test Sold Bench',
      sku: created.sku,
      unit_price_kobo: '45000000',
      line_total_kobo: '45000000',
    });
  });

  it('refuses a product that does not exist', async () => {
    await expect(deleteProduct(actor, NOT_A_PRODUCT)).rejects.toMatchObject({
      code: 'UNKNOWN_PRODUCT',
    });
  });

  it('keeps order lines out of every cascade that reaches products', async () => {
    // A regression guard on the schema rather than on the code. If anybody ever
    // "tidies" this foreign key to CASCADE, deleting a product would delete
    // lines off paid orders — receipts, revenue and all — and no application
    // check could prevent it.
    const fks = await query<{ conname: string; def: string }>(
      `SELECT conname, pg_get_constraintdef(oid) AS def
         FROM pg_constraint
        WHERE conrelid = 'order_items'::regclass AND contype = 'f'`,
    );
    const toProducts = fks.find((row) => row.conname === 'order_items_product_id_fkey');
    expect(toProducts?.def).toContain('ON DELETE SET NULL');
    for (const fk of fks) {
      if (fk.def.includes('REFERENCES products')) expect(fk.def).not.toContain('ON DELETE CASCADE');
    }
  });
});
