/**
 * Catalogue administration: the write side of the product catalogue.
 *
 * `catalogue.ts` is the storefront's read model and is deliberately read-only.
 * This module is its counterpart — everything that creates, edits, restocks,
 * archives or deletes a product — and it is the only place those writes live.
 *
 * Three rules shape the whole file.
 *
 * IDENTIFIERS ARE GENERATED, NEVER SUPPLIED. `sku` and `slug` are derived from
 * the department and the name. Nothing here reads either one from caller input,
 * so an injected identifier is dropped rather than trusted, and two admins
 * creating a product at the same moment cannot collide over a number.
 *
 * A PRODUCT IS CREATED WHOLE OR NOT AT ALL. The product row, its inventory row
 * and its delivery rules go in inside one transaction. A half-created product —
 * one with no inventory row, say — is invisibly unpurchasable, because
 * `reserve_stock` has nothing to lock.
 *
 * DELETION IS EARNED, NOT ASSERTED. Whether a product may be permanently
 * deleted is decided here, from the database, inside the deleting transaction.
 * The browser's opinion is not consulted; see `productReferences`.
 */

import { isPgError, PG_ERROR, query, queryMaybe, withTransaction, type Tx } from '@/lib/db';
import { nairaToKobo } from '@/lib/money';
import { disambiguateSlug, slugify } from '@/lib/slug';
import { skuPrefixForRootSlug } from '@/lib/taxonomy';
import { attachProductMedia } from './product-media';
import type { SessionUser } from './session';

/* ------------------------------------------------------------- read model -- */

export type AdminProductRow = {
  id: string;
  sku: string;
  name: string;
  slug: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  price_kobo: string;
  category_id: string;
  category_name: string;
  quantity: string;
  reserved: string;
  available: string;
  delivery_states: string;
  media_count: string;
  is_featured: boolean;
  created_at: Date;
  /**
   * Whether nothing currently points at this product.
   *
   * This exists so a row can offer the right confirmation dialog — "delete
   * permanently" versus "permanent deletion unavailable, disable instead" —
   * without eight COUNT subqueries per row. It is a hint for the UI and
   * nothing more: `deleteProduct` counts the references itself, inside the
   * transaction, and refuses regardless of what any form body claims. A stale
   * `true` here costs a readable error, not a bad delete.
   */
  deletable: boolean;
};

/**
 * The admin table. Unlike every listing in catalogue.ts this does NOT filter by
 * status — a DRAFT product that nobody can find on the storefront is exactly
 * what the admin came here to see.
 *
 * Stock, reserved and available are all three returned separately because they
 * answer different questions: available is what a customer can buy, reserved is
 * what is already promised, and stock is what is physically in the building.
 * Showing only one of them is how an admin talks themselves into overselling.
 */
export async function listAdminProducts(limit = 200): Promise<AdminProductRow[]> {
  return query<AdminProductRow>(
    `SELECT p.id, p.sku, p.name, p.slug, p.status, p.price_kobo::text AS price_kobo,
            p.category_id, c.name AS category_name, p.is_featured, p.created_at,
            COALESCE(i.quantity, 0)::text AS quantity,
            COALESCE(i.reserved, 0)::text AS reserved,
            GREATEST(COALESCE(i.quantity, 0) - COALESCE(i.reserved, 0), 0)::text AS available,
            (SELECT count(*) FROM product_delivery_options d WHERE d.product_id = p.id)::text AS delivery_states,
            (SELECT count(*) FROM product_media m WHERE m.product_id = p.id)::text AS media_count,
            -- EXISTS rather than count: the row only needs to know whether the
            -- set is empty, and these stop at the first match.
            NOT (
                 EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id)
              OR EXISTS (SELECT 1 FROM cart_items ci WHERE ci.product_id = p.id)
              OR EXISTS (SELECT 1 FROM reviews r WHERE r.product_id = p.id)
              OR EXISTS (SELECT 1 FROM wishlist_items w WHERE w.product_id = p.id)
              OR EXISTS (SELECT 1 FROM inventory_movements im
                           JOIN inventory i2 ON i2.id = im.inventory_id
                          WHERE i2.product_id = p.id)
              OR COALESCE(i.quantity, 0) + COALESCE(i.reserved, 0) > 0
            ) AS deletable
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN inventory i ON i.product_id = p.id AND i.variant_id IS NULL
      ORDER BY p.created_at DESC
      LIMIT $1`,
    [limit],
  );
}

export type AdminProductDetail = AdminProductRow & {
  description: string | null;
  specifications: Record<string, string>;
  tags: string[];
  is_bestseller: boolean;
  is_new_arrival: boolean;
  requires_quote: boolean;
  published_at: Date | null;
};

/** One product, for the edit page. Any status. */
export async function getAdminProduct(productId: string): Promise<AdminProductDetail | null> {
  return queryMaybe<AdminProductDetail>(
    `SELECT p.id, p.sku, p.name, p.slug, p.status, p.price_kobo::text AS price_kobo,
            p.category_id, c.name AS category_name, p.description, p.specifications, p.tags,
            p.is_featured, p.is_bestseller, p.is_new_arrival, p.requires_quote,
            p.published_at, p.created_at,
            COALESCE(i.quantity, 0)::text AS quantity,
            COALESCE(i.reserved, 0)::text AS reserved,
            GREATEST(COALESCE(i.quantity, 0) - COALESCE(i.reserved, 0), 0)::text AS available,
            (SELECT count(*) FROM product_delivery_options d WHERE d.product_id = p.id)::text AS delivery_states,
            (SELECT count(*) FROM product_media m WHERE m.product_id = p.id)::text AS media_count,
            NOT (
                 EXISTS (SELECT 1 FROM order_items oi WHERE oi.product_id = p.id)
              OR EXISTS (SELECT 1 FROM cart_items ci WHERE ci.product_id = p.id)
              OR EXISTS (SELECT 1 FROM reviews r WHERE r.product_id = p.id)
              OR EXISTS (SELECT 1 FROM wishlist_items w WHERE w.product_id = p.id)
              OR EXISTS (SELECT 1 FROM inventory_movements im
                           JOIN inventory i2 ON i2.id = im.inventory_id
                          WHERE i2.product_id = p.id)
              OR COALESCE(i.quantity, 0) + COALESCE(i.reserved, 0) > 0
            ) AS deletable
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN inventory i ON i.product_id = p.id AND i.variant_id IS NULL
      WHERE p.id = $1`,
    [productId],
  );
}

/* ------------------------------------------------------------- categories -- */

export type CategoryOption = {
  id: string;
  name: string;
  /** The root department, used to group the dropdown and to pick the prefix. */
  group: string;
  /** e.g. `FUR`. */
  skuPrefix: string;
  /**
   * What the next number for that prefix would be *right now*.
   *
   * This is a preview and the form labels it as one. The authoritative number
   * is handed out by `allocate_product_sku()` at save time, under a row lock,
   * so if another admin saves first this preview is simply one behind — which
   * is the honest failure mode. Nothing is reserved by rendering a page.
   */
  nextNumber: number;
};

type CategoryOptionRow = { id: string; name: string; root_slug: string; root_name: string };
type SequenceRow = { prefix: string; last_value: string };

/**
 * The category dropdown for the product form, with its SKU preview data.
 *
 * Products attach to leaf categories but SKUs are department-level, so each row
 * carries the root it descends from. Doing the walk here, once, means the
 * browser can show `UK-FUR-0006` the instant the admin picks "Dining Tables"
 * without a round trip — and means the prefix shown is the same one
 * `skuPrefixForCategory` will compute server-side, because both read the same
 * mapping in `taxonomy.ts`.
 */
export async function listCategoryOptions(): Promise<CategoryOption[]> {
  const [rows, sequences] = await Promise.all([
    query<CategoryOptionRow>(
      `WITH RECURSIVE up AS (
         SELECT c.id AS leaf_id, c.id, c.parent_id, c.slug, c.name
           FROM categories c
          WHERE c.is_active
         UNION ALL
         SELECT u.leaf_id, p.id, p.parent_id, p.slug, p.name
           FROM categories p
           JOIN up u ON u.parent_id = p.id
       )
       SELECT c.id, c.name, r.slug AS root_slug, r.name AS root_name
         FROM categories c
         JOIN up r ON r.leaf_id = c.id AND r.parent_id IS NULL
        WHERE c.is_active
        ORDER BY r.name, c.position, c.name`,
    ),
    query<SequenceRow>(`SELECT prefix, last_value::text AS last_value FROM product_sku_sequences`),
  ]);

  const counters = new Map(sequences.map((row) => [row.prefix, Number(row.last_value)]));

  return rows.map((row) => {
    const skuPrefix = skuPrefixForRootSlug(row.root_slug);
    return {
      id: row.id,
      name: row.name,
      group: row.root_name,
      skuPrefix,
      nextNumber: (counters.get(skuPrefix) ?? 0) + 1,
    };
  });
}

/* ------------------------------------------------------------ identifiers -- */

type RootSlugRow = { slug: string };

/**
 * The department code for the category a product is being filed under.
 *
 * Products attach to leaves ("dining-tables") but SKUs are department-level, so
 * this walks up `parent_id` to the root and maps that. The walk happens in SQL
 * rather than in the taxonomy file because categories live in the database and
 * admins can add them at runtime — the file is the seed, not the truth.
 *
 * Throws if the category does not exist or is inactive, which is what stops an
 * arbitrary uuid in the form body from reaching the INSERT.
 */
async function skuPrefixForCategory(tx: Tx, categoryId: string): Promise<string> {
  const exists = await tx.queryMaybe<{ id: string; is_active: boolean }>(
    `SELECT id, is_active FROM categories WHERE id = $1`,
    [categoryId],
  );
  if (!exists) throw new CatalogueError('UNKNOWN_CATEGORY');
  if (!exists.is_active) throw new CatalogueError('INACTIVE_CATEGORY');

  const root = await tx.queryMaybe<RootSlugRow>(
    `WITH RECURSIVE up AS (
       SELECT id, parent_id, slug FROM categories WHERE id = $1
       UNION ALL
       SELECT c.id, c.parent_id, c.slug FROM categories c JOIN up u ON u.parent_id = c.id
     )
     SELECT slug FROM up WHERE parent_id IS NULL LIMIT 1`,
    [categoryId],
  );
  return skuPrefixForRootSlug(root?.slug ?? null);
}

/**
 * Allocates the next SKU for a category.
 *
 * The counter lives in the database and is incremented under a row lock by
 * `allocate_product_sku`, so this is safe when two admins save at the same
 * instant. Nothing here reads `max(sku)`.
 */
async function allocateSku(tx: Tx, categoryId: string): Promise<string> {
  const prefix = await skuPrefixForCategory(tx, categoryId);
  const row = await tx.queryOne<{ sku: string }>(`SELECT allocate_product_sku($1) AS sku`, [prefix]);
  return row.sku;
}

/**
 * Picks a free slug for a name.
 *
 * Checks candidates against the table rather than against a cached set, so a
 * product created by another admin a second ago is still seen. The UNIQUE index
 * on `products.slug` remains the real guarantee — this loop is what turns that
 * guarantee into `-2` instead of an error.
 *
 * `excludeId` lets the edit path ask "is this slug free, ignoring myself".
 */
async function chooseSlug(
  tx: Tx,
  name: string,
  fallback: string,
  excludeId: string | null = null,
): Promise<string> {
  const base = slugify(name) || slugify(fallback) || 'product';
  const taken = new Set<string>();
  const rows = await tx.query<{ slug: string }>(
    `SELECT slug FROM products WHERE (slug = $1 OR slug LIKE $1 || '-%') AND ($2::uuid IS NULL OR id <> $2)`,
    [base, excludeId],
  );
  for (const row of rows) taken.add(row.slug);
  return disambiguateSlug(base, (candidate) => taken.has(candidate), { discriminator: fallback });
}

/* ----------------------------------------------------------------- errors -- */

/**
 * A failure an admin can read.
 *
 * The point of this class is that nothing in the admin UI ever renders a
 * PostgreSQL message. `duplicate key value violates unique constraint
 * "products_sku_key"` is a fact about an index, not an instruction to a person;
 * the caller maps these codes to sentences instead.
 */
export class CatalogueError extends Error {
  constructor(public readonly code: CatalogueErrorCode) {
    super(code);
    this.name = 'CatalogueError';
  }
}

export type CatalogueErrorCode =
  | 'UNKNOWN_CATEGORY'
  | 'INACTIVE_CATEGORY'
  | 'UNKNOWN_PRODUCT'
  | 'DUPLICATE_STATE'
  | 'IDENTIFIER_RACE'
  | 'STOCK_BELOW_RESERVED'
  | 'PRODUCT_REFERENCED';

/* ------------------------------------------------------------------ audit -- */

/**
 * Records an administrative action.
 *
 * Follows the dotted-lowercase convention already in `audit_logs`
 * (`payment.amount_mismatch`, `inventory.oversold`). The metadata carries ids,
 * amounts and counts only — never a token, a password or a payment credential.
 */
async function recordAudit(
  tx: Tx,
  actor: SessionUser,
  action: string,
  productId: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await tx.query(
    `INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, 'product', $4, $5::jsonb)`,
    [actor.id, actor.email, action, productId, JSON.stringify(metadata)],
  );
}

/**
 * The same record, outside a transaction.
 *
 * Media reordering is a single statement in its own transaction, so there is no
 * surrounding `tx` to hand in, and an audit row for it is not worth opening one
 * for. The distinction matters in one direction only: a create or a price change
 * must be audited atomically with the change itself, and those keep the `tx`
 * form.
 */
export async function recordAdminAudit(
  actor: SessionUser,
  action: string,
  productId: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  await query(
    `INSERT INTO audit_logs (actor_id, actor_email, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, 'product', $4, $5::jsonb)`,
    [actor.id, actor.email, action, productId, JSON.stringify(metadata)],
  );
}

/* ------------------------------------------------------------------ money -- */

/**
 * Turns the naira string an admin typed into integer kobo.
 *
 * `nairaToKobo` takes a number and rounds on the decimal digits of `String(n)`,
 * which is the shortest decimal that round-trips to that double. For a value
 * matching `nairaAmountSchema` — at most ten digits and at most two decimal
 * places — that shortest form IS what the admin typed, so the conversion sees
 * the literal and not a binary approximation of it. Values outside that shape
 * never reach here; the schema rejects them with a readable message first.
 *
 * Nothing downstream re-derives a price from a float: the kobo integer returned
 * here is what goes in the column and what `priceLines` later reads back.
 */
function priceToKobo(priceNaira: string): number {
  return nairaToKobo(Number(priceNaira));
}

/* --------------------------------------------------------------- creation -- */

export type DeliveryRuleInput = {
  state: string;
  feeKobo: number;
  minMinutes: number;
  maxMinutes: number;
};

export type CreateProductInput = {
  name: string;
  categoryId: string;
  priceNaira: string;
  quantity: number;
  description?: string | null;
  status: 'DRAFT' | 'PUBLISHED';
  delivery?: readonly DeliveryRuleInput[];
  /**
   * Assets uploaded from the create form before the product existed.
   *
   * The upload endpoint pins the bytes and writes `media_assets` immediately,
   * so by the time this runs the images are real and only the link is missing.
   * They are attached inside the same transaction as the product, so a product
   * never appears in the table with its images half-attached.
   */
  mediaIds?: readonly string[];
};

export type CreatedProduct = { id: string; sku: string; slug: string };

/**
 * Creates a product, its stock row and its delivery rules in one transaction.
 *
 * Atomicity is the point. A product whose inventory row failed to insert looks
 * finished in the admin table and is silently unbuyable on the storefront,
 * because `reserve_stock` finds no row to lock and returns false. Either all of
 * it lands or none of it does.
 *
 * The retry exists for one narrow case: two admins allocating slugs from the
 * same base name in overlapping transactions. Both read the same "taken" set,
 * both pick `-2`, and the loser hits the UNIQUE index. Retrying re-reads the
 * set, by which time the winner has committed. It is a retry on a genuine race,
 * not a way to paper over unvalidated input.
 */
export async function createProduct(
  actor: SessionUser,
  input: CreateProductInput,
): Promise<CreatedProduct> {
  const priceKobo = priceToKobo(input.priceNaira);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await withTransaction(async (tx) => {
        const sku = await allocateSku(tx, input.categoryId);
        const slug = await chooseSlug(tx, input.name, sku);

        const product = await tx.queryOne<{ id: string }>(
          `INSERT INTO products (sku, name, slug, category_id, description, price_kobo, status, published_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::product_status,
                   CASE WHEN $7 = 'PUBLISHED' THEN now() ELSE NULL END)
           RETURNING id`,
          [sku, input.name, slug, input.categoryId, input.description || null, priceKobo, input.status],
        );

        // Stock lives in its own table, and a product without a row there is
        // unpurchasable rather than unlimited. Created here, in the same
        // transaction, with whatever opening quantity the admin gave.
        await tx.query(
          `INSERT INTO inventory (product_id, quantity, reserved, track_inventory)
           VALUES ($1, $2, 0, true)
           ON CONFLICT DO NOTHING`,
          [product.id, input.quantity],
        );

        for (const rule of input.delivery ?? []) {
          await insertDeliveryRule(tx, product.id, rule);
        }

        const attached = await attachProductMedia(tx, product.id, input.mediaIds ?? []);

        await recordAudit(tx, actor, 'product.created', product.id, {
          sku,
          slug,
          status: input.status,
          price_kobo: priceKobo,
          opening_quantity: input.quantity,
          delivery_states: (input.delivery ?? []).length,
          media_attached: attached,
        });

        return { id: product.id, sku, slug };
      });
    } catch (error) {
      const racedOnIdentifier =
        isPgError(error, PG_ERROR.UNIQUE_VIOLATION) && attempt < 2;
      if (!racedOnIdentifier) throw error;
    }
  }
  throw new CatalogueError('IDENTIFIER_RACE');
}

/* ----------------------------------------------------------------- editing -- */

export type UpdateProductInput = {
  name: string;
  categoryId: string;
  priceNaira: string;
  description?: string | null;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  specifications?: Record<string, string>;
  tags?: readonly string[];
  isFeatured: boolean;
  isBestseller: boolean;
  isNewArrival: boolean;
  requiresQuote: boolean;
};

/**
 * Updates a product.
 *
 * Two things deliberately do not change here.
 *
 * The SKU is immutable. It is printed on packing lists and quoted back by
 * customers, so renaming "Dining Table" to "Dining Set" is a label change and
 * must not renumber the product. There is no code path in this module that
 * writes `sku` on an existing row.
 *
 * The slug is preserved for anything that has ever been published. A published
 * slug is a URL somebody may have shared or a search engine may have indexed,
 * and silently moving it turns those into 404s. A product still in DRAFT has no
 * public URL yet, so its slug follows the name.
 */
export async function updateProduct(
  actor: SessionUser,
  productId: string,
  input: UpdateProductInput,
): Promise<void> {
  const priceKobo = priceToKobo(input.priceNaira);

  await withTransaction(async (tx) => {
    const before = await tx.queryMaybe<{
      sku: string;
      slug: string;
      price_kobo: string;
      status: string;
      published_at: Date | null;
    }>(
      `SELECT sku, slug, price_kobo::text AS price_kobo, status, published_at
         FROM products WHERE id = $1 FOR UPDATE`,
      [productId],
    );
    if (!before) throw new CatalogueError('UNKNOWN_PRODUCT');

    // Validates the category and, for a draft, gives the slug generator a
    // fallback. Also rejects an arbitrary uuid before the UPDATE.
    await skuPrefixForCategory(tx, input.categoryId);

    const everPublished = before.published_at !== null || before.status === 'PUBLISHED';
    const slug = everPublished ? before.slug : await chooseSlug(tx, input.name, before.sku, productId);

    await tx.query(
      `UPDATE products
          SET name = $2, slug = $3, category_id = $4, description = $5, price_kobo = $6,
              status = $7::product_status, specifications = $8::jsonb, tags = $9::text[],
              is_featured = $10, is_bestseller = $11, is_new_arrival = $12, requires_quote = $13,
              published_at = CASE
                WHEN $7 = 'PUBLISHED' AND published_at IS NULL THEN now()
                ELSE published_at END,
              updated_at = now()
        WHERE id = $1`,
      [
        productId,
        input.name,
        slug,
        input.categoryId,
        input.description || null,
        priceKobo,
        input.status,
        JSON.stringify(input.specifications ?? {}),
        input.tags ?? [],
        input.isFeatured,
        input.isBestseller,
        input.isNewArrival,
        input.requiresQuote,
      ],
    );

    await recordAudit(tx, actor, 'product.updated', productId, {
      sku: before.sku,
      slug_changed: slug !== before.slug ? { from: before.slug, to: slug } : null,
    });

    // Price and status get their own entries. "What did this cost in March" and
    // "who took it off sale" are the two questions actually asked of an audit
    // log, and neither should require diffing a generic update record.
    if (before.price_kobo !== String(priceKobo)) {
      await recordAudit(tx, actor, 'product.price_changed', productId, {
        sku: before.sku,
        from_kobo: before.price_kobo,
        to_kobo: priceKobo,
      });
    }
    if (before.status !== input.status) {
      await recordAudit(tx, actor, 'product.status_changed', productId, {
        sku: before.sku,
        from: before.status,
        to: input.status,
      });
    }
  });
}

/**
 * Changes only the status — the Disable / Publish row action.
 *
 * ARCHIVED is this schema's disabled state (the `product_status` enum has no
 * DISABLED member, and inventing one would mean an enum migration for a word).
 * Archiving is sufficient for the behaviour that matters: every storefront
 * query in catalogue.ts filters `status = 'PUBLISHED'`, so an archived product
 * leaves discovery, leaves search, and stops resolving in `priceLines` — while
 * its order history, its media and its analytics all stay exactly where they
 * are.
 */
export async function setProductStatus(
  actor: SessionUser,
  productId: string,
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED',
): Promise<void> {
  await withTransaction(async (tx) => {
    const before = await tx.queryMaybe<{ sku: string; status: string }>(
      `SELECT sku, status FROM products WHERE id = $1 FOR UPDATE`,
      [productId],
    );
    if (!before) throw new CatalogueError('UNKNOWN_PRODUCT');
    if (before.status === status) return;

    await tx.query(
      `UPDATE products
          SET status = $2::product_status,
              published_at = CASE WHEN $2 = 'PUBLISHED' AND published_at IS NULL THEN now() ELSE published_at END,
              updated_at = now()
        WHERE id = $1`,
      [productId, status],
    );
    await recordAudit(tx, actor, 'product.status_changed', productId, {
      sku: before.sku,
      from: before.status,
      to: status,
    });
  });
}

/* --------------------------------------------------------------- inventory -- */

/**
 * Sets stock to an absolute figure and writes the movement that explains it.
 *
 * Only ever called from a server action. The browser never touches `inventory`:
 * it posts an intended level, and the delta is worked out here against the row
 * it locks, so two admins saving at once cannot interleave into a lost update.
 *
 * Refuses to drop stock below what is already reserved. That would trip the
 * `reserved_within_stock` CHECK, and a raw 23514 is not something to show an
 * admin — the reserved units are promised to orders that have not shipped yet.
 */
export async function setInventoryQuantity(
  actor: SessionUser,
  productId: string,
  quantity: number,
): Promise<{ from: number; to: number }> {
  return withTransaction(async (tx) => {
    const row = await tx.queryMaybe<{
      id: string;
      quantity: number;
      reserved: number;
      allow_backorder: boolean;
      sku: string;
    }>(
      `SELECT i.id, i.quantity, i.reserved, i.allow_backorder, p.sku
         FROM inventory i JOIN products p ON p.id = i.product_id
        WHERE i.product_id = $1 AND i.variant_id IS NULL
        FOR UPDATE OF i`,
      [productId],
    );
    if (!row) throw new CatalogueError('UNKNOWN_PRODUCT');
    if (!row.allow_backorder && quantity < row.reserved) {
      throw new CatalogueError('STOCK_BELOW_RESERVED');
    }

    const delta = quantity - row.quantity;
    if (delta === 0) return { from: row.quantity, to: quantity };

    await tx.query(`UPDATE inventory SET quantity = $2, updated_at = now() WHERE id = $1`, [
      row.id,
      quantity,
    ]);
    // Every other stock mutation in this codebase leaves a movement row. An
    // admin correction is the one most worth being able to trace later.
    await tx.query(
      `INSERT INTO inventory_movements (inventory_id, delta, reason, note, actor_id)
       VALUES ($1, $2, 'ADJUSTMENT', $3, $4)`,
      [row.id, delta, `Admin set stock to ${quantity}`, actor.id],
    );
    await recordAudit(tx, actor, 'product.inventory_changed', productId, {
      sku: row.sku,
      from: row.quantity,
      to: quantity,
      delta,
    });
    return { from: row.quantity, to: quantity };
  });
}

/* ---------------------------------------------------------------- delivery -- */

async function insertDeliveryRule(tx: Tx, productId: string, rule: DeliveryRuleInput): Promise<void> {
  try {
    await tx.query(
      `INSERT INTO product_delivery_options
         (product_id, state, fee_kobo, min_duration_minutes, max_duration_minutes)
       VALUES ($1, $2, $3, $4, $5)`,
      [productId, rule.state, rule.feeKobo, rule.minMinutes, rule.maxMinutes],
    );
  } catch (error) {
    // UNIQUE (product_id, state). Two tabs both adding Kano is the expected
    // way to hit this, and "you have already set a rule for Kano" is a
    // sentence; the constraint name is not.
    if (isPgError(error, PG_ERROR.UNIQUE_VIOLATION)) throw new CatalogueError('DUPLICATE_STATE');
    throw error;
  }
}

/** Adds or replaces the rule for one state. */
export async function upsertDeliveryRule(
  actor: SessionUser,
  productId: string,
  rule: DeliveryRuleInput,
): Promise<void> {
  await withTransaction(async (tx) => {
    const product = await tx.queryMaybe<{ sku: string }>(`SELECT sku FROM products WHERE id = $1`, [
      productId,
    ]);
    if (!product) throw new CatalogueError('UNKNOWN_PRODUCT');

    await tx.query(
      `INSERT INTO product_delivery_options
         (product_id, state, fee_kobo, min_duration_minutes, max_duration_minutes)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ON CONSTRAINT product_delivery_options_unique_state
       DO UPDATE SET fee_kobo = EXCLUDED.fee_kobo,
                     min_duration_minutes = EXCLUDED.min_duration_minutes,
                     max_duration_minutes = EXCLUDED.max_duration_minutes,
                     updated_at = now()`,
      [productId, rule.state, rule.feeKobo, rule.minMinutes, rule.maxMinutes],
    );
    await recordAudit(tx, actor, 'product.delivery_updated', productId, {
      sku: product.sku,
      state: rule.state,
      fee_kobo: rule.feeKobo,
      min_minutes: rule.minMinutes,
      max_minutes: rule.maxMinutes,
    });
  });
}

/** Removes the rule for one state, falling that state back to the zone system. */
export async function removeDeliveryRule(
  actor: SessionUser,
  productId: string,
  state: string,
): Promise<void> {
  await withTransaction(async (tx) => {
    const removed = await tx.query<{ state: string }>(
      `DELETE FROM product_delivery_options WHERE product_id = $1 AND state = $2 RETURNING state`,
      [productId, state],
    );
    if (removed.length > 0) {
      await recordAudit(tx, actor, 'product.delivery_removed', productId, { state });
    }
  });
}

/* -------------------------------------------------- references and deletion -- */

export type ReferenceKind =
  | 'order_items'
  | 'cart_items'
  | 'reviews'
  | 'wishlist_items'
  | 'inventory_movements'
  | 'stock_on_hand'
  | 'product_variants'
  | 'product_media';

export type ProductReferences = {
  blocking: { kind: ReferenceKind; count: number }[];
  cascading: { kind: ReferenceKind; count: number }[];
  deletable: boolean;
};

type ReferenceCountRow = {
  order_items: string;
  cart_items: string;
  reviews: string;
  wishlist_items: string;
  inventory_movements: string;
  stock_on_hand: string;
  product_variants: string;
  product_media: string;
};

/**
 * Counts everything that points at a product, and decides whether it may be
 * permanently deleted.
 *
 * The split matters. BLOCKING references are records of something that actually
 * happened or that a customer is in the middle of: a line on someone's order, a
 * product sitting in a live basket, a review somebody wrote, stock physically
 * on a shelf. CASCADING references are the product's own configuration —
 * variants, media links — which exist only to describe it and go when it goes.
 *
 * Note what is NOT relied on here. `cart_items.product_id` is ON DELETE CASCADE
 * and `order_items.product_id` is ON DELETE SET NULL, so the database will
 * happily delete a product that is in six baskets and on thirty orders: it will
 * quietly empty the baskets and null the order links. That is precisely why
 * this check exists in the application, inside the deleting transaction, rather
 * than being left to the foreign keys.
 *
 * This runs on `tx` when called from `deleteProduct`, so the counts are read
 * under the same snapshot as the DELETE that follows them.
 */
export async function productReferences(
  productId: string,
  tx?: Tx,
): Promise<ProductReferences> {
  const runner = tx ? tx.query.bind(tx) : query;
  const rows = await runner<ReferenceCountRow>(
    `SELECT
       (SELECT count(*) FROM order_items      WHERE product_id = $1)::text AS order_items,
       (SELECT count(*) FROM cart_items       WHERE product_id = $1)::text AS cart_items,
       (SELECT count(*) FROM reviews          WHERE product_id = $1)::text AS reviews,
       (SELECT count(*) FROM wishlist_items   WHERE product_id = $1)::text AS wishlist_items,
       (SELECT count(*) FROM inventory_movements m
          JOIN inventory i ON i.id = m.inventory_id
         WHERE i.product_id = $1)::text AS inventory_movements,
       (SELECT COALESCE(sum(quantity + reserved), 0) FROM inventory
         WHERE product_id = $1)::text AS stock_on_hand,
       (SELECT count(*) FROM product_variants WHERE product_id = $1)::text AS product_variants,
       (SELECT count(*) FROM product_media    WHERE product_id = $1)::text AS product_media
       -- Anchored on the product itself, so an id that names nothing returns no
       -- row at all. Without this FROM every count is a scalar subquery, the
       -- SELECT always yields exactly one row of zeroes, and a product that does
       -- not exist reports back as safe to delete — the guard below could never
       -- fire.
       FROM products WHERE id = $1`,
    [productId],
  );
  const row = rows[0];
  if (!row) throw new CatalogueError('UNKNOWN_PRODUCT');

  const at = (kind: ReferenceKind) => ({ kind, count: Number(row[kind as keyof ReferenceCountRow]) });
  const blocking = (
    [
      'order_items',
      'cart_items',
      'reviews',
      'wishlist_items',
      'inventory_movements',
      'stock_on_hand',
    ] as const
  )
    .map(at)
    .filter((entry) => entry.count > 0);
  const cascading = (['product_variants', 'product_media'] as const)
    .map(at)
    .filter((entry) => entry.count > 0);

  return { blocking, cascading, deletable: blocking.length === 0 };
}

/**
 * Permanently deletes a product, but only if nothing depends on it.
 *
 * The reference check is repeated inside this transaction even though the UI
 * already ran it to decide which buttons to show. The UI's answer is a
 * courtesy; this one is the decision. Between rendering the page and clicking
 * Delete, a customer can add the product to a basket — so the row is locked
 * FOR UPDATE and the counts are re-read under that lock before the DELETE.
 *
 * A referenced product is archived instead, which is what the caller offers the
 * admin. Nothing in this function deletes an order, an order item, or anything
 * else that a customer or the accounts need later.
 */
export async function deleteProduct(
  actor: SessionUser,
  productId: string,
): Promise<{ deleted: boolean; references: ProductReferences; sku: string; name: string }> {
  return withTransaction(async (tx) => {
    const product = await tx.queryMaybe<{ sku: string; name: string }>(
      `SELECT sku, name FROM products WHERE id = $1 FOR UPDATE`,
      [productId],
    );
    if (!product) throw new CatalogueError('UNKNOWN_PRODUCT');

    const references = await productReferences(productId, tx);
    if (!references.deletable) {
      return { deleted: false, references, sku: product.sku, name: product.name };
    }

    // Written before the DELETE so the entry survives it: audit_logs.entity_id
    // is a plain uuid with no foreign key, by design, so the record of a
    // deletion outlives the thing deleted.
    await recordAudit(tx, actor, 'product.deleted', productId, {
      sku: product.sku,
      name: product.name,
      cascaded: references.cascading,
    });
    await tx.query(`DELETE FROM products WHERE id = $1`, [productId]);

    return { deleted: true, references, sku: product.sku, name: product.name };
  });
}
