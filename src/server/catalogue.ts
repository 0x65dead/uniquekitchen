/**
 * Catalogue access — products, categories, search.
 *
 * All SQL is visible and parameterised. Two things are worth stating:
 *
 *  - Price always comes from the catalogue row, never from the caller. Nothing
 *    in this module accepts a price as input.
 *
 *  - Only PUBLISHED products are visible to the storefront. The published filter
 *    is applied inside these functions rather than left to the caller, so a
 *    forgotten `status` clause in a new page cannot leak a draft.
 */

import { query, queryMaybe } from '@/lib/db';
import { koboFromDb } from '@/lib/money';
import type { SearchInput } from '@/lib/validation';

/* ------------------------------------------------------------------ types -- */

export interface CategorySummary {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  description: string | null;
  imageCid: string | null;
  position: number;
  productCount: number;
}

export interface ProductImage {
  mediaId: string;
  mimeType: string;
  cid: string;
  altText: string | null;
  position: number;
  width: number | null;
  height: number | null;
}

export interface ProductVariant {
  id: string;
  sku: string;
  name: string;
  options: Record<string, unknown>;
  /** First explicitly linked, ready public image for this variant, if any. */
  imageCid: string | null;
  /** Resolved: the variant's own price, or the product's when it inherits. */
  priceKobo: number;
  compareAtKobo: number | null;
  inStock: boolean;
  availableQuantity: number | null;
}

export interface ProductSummary {
  id: string;
  sku: string;
  name: string;
  slug: string;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  priceKobo: number;
  compareAtKobo: number | null;
  discountPercent: number | null;
  isFeatured: boolean;
  isBestseller: boolean;
  isNewArrival: boolean;
  requiresQuote: boolean;
  tags: string[];
  ratingAvg: number;
  ratingCount: number;
  soldCount: number;
  availableQuantity: number | null;
  variantCount: number;
  quickAddVariantId: string | null;
  dealEndsAt: string | null;
  primaryImageCid: string | null;
  primaryImageAlt: string | null;
  inStock: boolean;
  publishedAt: string | null;
}

export interface ProductDetail extends ProductSummary {
  description: string | null;
  specifications: Record<string, unknown>;
  dimensions: Record<string, unknown> | null;
  weightGrams: number | null;
  seoTitle: string | null;
  seoDescription: string | null;
  shippingInfo: string | null;
  returnInfo: string | null;
  images: ProductImage[];
  variants: ProductVariant[];
  availableQuantity: number | null;
  lowStock: boolean;
  categoryPathSlugs: string[];
}

export interface ProductPage {
  items: ProductSummary[];
  total: number;
  page: number;
  perPage: number;
  pageCount: number;
}

export interface CatalogueFacets {
  minPriceKobo: number;
  maxPriceKobo: number;
  categories: { id: string; name: string; slug: string; count: number }[];
  tags: { tag: string; count: number }[];
  /**
   * How many products carry at least one review. Zero means a "Top rated" sort
   * has nothing to rank, so the control is not offered — see `sortOptionsFor`.
   */
  ratedProducts: number;
}

/* ------------------------------------------------------------------- rows -- */

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  slug: string;
  category_id: string;
  category_name: string;
  category_slug: string;
  price_kobo: string;
  compare_at_kobo: string | null;
  is_featured: boolean;
  is_bestseller: boolean;
  is_new_arrival: boolean;
  requires_quote: boolean;
  tags: string[];
  rating_avg: string;
  rating_count: number;
  sold_count: string;
  available_quantity: string | null;
  variant_count: string;
  quick_add_variant_id: string | null;
  deal_ends_at: Date | null;
  primary_image_cid: string | null;
  primary_image_alt: string | null;
  in_stock: boolean;
  published_at: Date | null;
}

/**
 * Shared select list. Every storefront listing renders the same card, so they
 * all read the same columns — a card that silently lacks a rating or a discount
 * badge in one listing and not another is the kind of inconsistency that makes a
 * site feel unfinished.
 */
const IN_STOCK_SQL = `EXISTS (
    SELECT 1 FROM inventory i
     WHERE i.product_id = p.id
       AND (i.track_inventory = false OR i.allow_backorder = true
            OR i.quantity - i.reserved > 0)
  )`;

const PRODUCT_SELECT = `
  p.id, p.sku, p.name, p.slug,
  p.category_id, c.name AS category_name, c.slug AS category_slug,
  p.price_kobo, p.compare_at_kobo,
  p.is_featured, p.is_bestseller, p.is_new_arrival, p.requires_quote,
  p.tags, p.rating_avg, p.rating_count, p.published_at, p.deal_ends_at,
  (
    SELECT COALESCE(SUM(oi.quantity), 0)
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
     WHERE oi.product_id = p.id
       AND o.payment_state IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
  ) AS sold_count,
  (
    SELECT CASE
      WHEN EXISTS (
        SELECT 1 FROM inventory i
         WHERE i.product_id = p.id AND i.track_inventory
      )
      THEN COALESCE((
        SELECT SUM(GREATEST(i.quantity - i.reserved, 0))
          FROM inventory i
         WHERE i.product_id = p.id AND i.track_inventory
      ), 0)
      ELSE NULL
    END
  ) AS available_quantity,
  (
    SELECT count(*) FROM product_variants pv
     WHERE pv.product_id = p.id AND pv.is_active
  ) AS variant_count,
  (
    SELECT CASE WHEN count(*) = 1 THEN (array_agg(pv.id))[1] ELSE NULL END
      FROM product_variants pv
     WHERE pv.product_id = p.id AND pv.is_active
  ) AS quick_add_variant_id,
  (
    SELECT m.cid FROM product_media pm
      JOIN media_assets m ON m.id = pm.media_id
     WHERE pm.product_id = p.id AND m.status = 'READY' AND m.mime_type LIKE 'image/%'
     ORDER BY pm.position, m.created_at
     LIMIT 1
  ) AS primary_image_cid,
  (
    SELECT coalesce(pm.alt_text, m.alt_text) FROM product_media pm
      JOIN media_assets m ON m.id = pm.media_id
     WHERE pm.product_id = p.id AND m.status = 'READY'
     ORDER BY pm.position, m.created_at
     LIMIT 1
  ) AS primary_image_alt,
  ${IN_STOCK_SQL} AS in_stock
`;

function discountPercent(priceKobo: number, compareAtKobo: number | null): number | null {
  if (compareAtKobo === null || compareAtKobo <= priceKobo) return null;
  const percent = Math.round(((compareAtKobo - priceKobo) / compareAtKobo) * 100);
  return percent > 0 ? percent : null;
}

function toSummary(row: ProductRow): ProductSummary {
  const priceKobo = koboFromDb(row.price_kobo, 'price');
  const compareAtKobo = row.compare_at_kobo === null ? null : koboFromDb(row.compare_at_kobo, 'compare at');
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    slug: row.slug,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categorySlug: row.category_slug,
    priceKobo,
    compareAtKobo,
    discountPercent: discountPercent(priceKobo, compareAtKobo),
    isFeatured: row.is_featured,
    isBestseller: row.is_bestseller,
    isNewArrival: row.is_new_arrival,
    requiresQuote: row.requires_quote,
    tags: row.tags ?? [],
    ratingAvg: Number(row.rating_avg),
    ratingCount: row.rating_count,
    soldCount: Number(row.sold_count),
    availableQuantity: row.available_quantity === null ? null : Number(row.available_quantity),
    variantCount: Number(row.variant_count),
    quickAddVariantId: row.quick_add_variant_id,
    dealEndsAt: row.deal_ends_at ? row.deal_ends_at.toISOString() : null,
    primaryImageCid: row.primary_image_cid,
    primaryImageAlt: row.primary_image_alt,
    inStock: row.in_stock,
    publishedAt: row.published_at ? row.published_at.toISOString() : null,
  };
}

/* -------------------------------------------------------------- categories -- */

export async function listCategories(): Promise<CategorySummary[]> {
  const rows = await query<{
    id: string;
    parent_id: string | null;
    name: string;
    slug: string;
    description: string | null;
    image_cid: string | null;
    position: number;
    product_count: string;
  }>(
    `SELECT c.id, c.parent_id, c.name, c.slug, c.description, c.image_cid, c.position,
            (
              SELECT count(*) FROM products p
               WHERE p.status = 'PUBLISHED'
                 AND (p.category_id = c.id
                      OR p.category_id IN (SELECT id FROM categories WHERE parent_id = c.id))
            ) AS product_count
       FROM categories c
      WHERE c.is_active
      ORDER BY c.position, c.name`,
  );

  return rows.map((row) => ({
    id: row.id,
    parentId: row.parent_id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    imageCid: row.image_cid,
    position: row.position,
    productCount: Number(row.product_count),
  }));
}


/**
 * In-stock counts by top-level department, using the same eligibility rule as
 * PRODUCT_SELECT. This is additive: existing listCategories callers keep the
 * original CategorySummary shape and published productCount semantics.
 */
export async function listInStockCategoryCounts(): Promise<Map<string, number>> {
  const rows = await query<{ slug: string; in_stock_count: string }>(
    `WITH RECURSIVE department_tree AS (
       SELECT id AS department_id, id AS category_id
         FROM categories
        WHERE parent_id IS NULL
       UNION ALL
       SELECT tree.department_id, child.id
         FROM categories child
         JOIN department_tree tree ON child.parent_id = tree.category_id
     )
     SELECT department.slug,
            count(DISTINCT p.id)::text AS in_stock_count
       FROM categories department
       LEFT JOIN department_tree tree ON tree.department_id = department.id
       LEFT JOIN products p
         ON p.category_id = tree.category_id
        AND p.status = 'PUBLISHED'
        AND ${IN_STOCK_SQL}
      WHERE department.parent_id IS NULL AND department.is_active
      GROUP BY department.slug`,
  );
  return new Map(rows.map((row) => [row.slug, Number(row.in_stock_count)]));
}

export async function getCategoryBySlug(slug: string): Promise<CategorySummary | null> {
  const all = await listCategories();
  return all.find((category) => category.slug === slug) ?? null;
}

/**
 * The category and all of its descendants, as ids. Used so that browsing
 * "Women's Fashion" shows Atamfa and Lace products too, rather than only items
 * filed directly against the parent.
 */
export async function categoryWithDescendants(categoryId: string): Promise<string[]> {
  const rows = await query<{ id: string }>(
    `WITH RECURSIVE tree AS (
       SELECT id FROM categories WHERE id = $1
       UNION ALL
       SELECT c.id FROM categories c JOIN tree t ON c.parent_id = t.id
     )
     SELECT id FROM tree`,
    [categoryId],
  );
  return rows.map((row) => row.id);
}

/* ------------------------------------------------------------------ search -- */

interface WhereBuild {
  clauses: string[];
  params: unknown[];
}

/**
 * Build the shared WHERE for listing and counting.
 *
 * Every value is a bound parameter. The only strings interpolated into SQL are
 * fixed clause templates chosen by this function — never caller input.
 */
async function buildProductWhere(input: SearchInput): Promise<WhereBuild & { relevance: string | null }> {
  const clauses: string[] = [`p.status = 'PUBLISHED'`];
  const params: unknown[] = [];
  let relevance: string | null = null;

  const term = input.q?.trim();
  if (term) {
    params.push(term);
    const q = `$${params.length}`;
    // Full-text for phrase and stem matching, trigram for typos, SKU for staff
    // and for customers reading a code off a printed receipt.
    //
    // A single % is correct here: node-postgres does no printf formatting, so %
    // is the pg_trgm similarity operator and '%' is a literal LIKE wildcard.
    clauses.push(`(
      to_tsvector('english', p.name || ' ' || coalesce(p.description, '')) @@ websearch_to_tsquery('english', ${q})
      OR p.name % ${q}
      OR p.sku ILIKE '%' || ${q} || '%'
      OR EXISTS (SELECT 1 FROM unnest(p.tags) AS tag WHERE tag ILIKE '%' || ${q} || '%')
    )`);
    relevance = `(
      ts_rank_cd(to_tsvector('english', p.name || ' ' || coalesce(p.description, '')), websearch_to_tsquery('english', ${q})) * 4
      + similarity(p.name, ${q}) * 2
      + CASE WHEN p.sku ILIKE ${q} THEN 5 ELSE 0 END
    )`;
  }

  if (input.category) {
    const category = await queryMaybe<{ id: string }>(
      `SELECT id FROM categories WHERE slug = $1 AND is_active`,
      [input.category],
    );
    if (!category) {
      // An unknown category slug must return nothing, not everything.
      clauses.push('false');
    } else {
      const ids = await categoryWithDescendants(category.id);
      params.push(ids);
      clauses.push(`p.category_id = ANY($${params.length}::uuid[])`);
    }
  }

  if (input.minPrice !== undefined) {
    params.push(input.minPrice * 100);
    clauses.push(`p.price_kobo >= $${params.length}`);
  }
  if (input.maxPrice !== undefined) {
    params.push(input.maxPrice * 100);
    clauses.push(`p.price_kobo <= $${params.length}`);
  }

  if (input.tags && input.tags.length > 0) {
    params.push(input.tags);
    clauses.push(`p.tags && $${params.length}::text[]`);
  }

  if (input.inStock) {
    clauses.push(IN_STOCK_SQL);
  }

  return { clauses, params, relevance };
}

/** Sort is a closed set mapped to fixed SQL. Caller input never reaches ORDER BY. */
function orderBy(sort: SearchInput['sort'], relevance: string | null): string {
  switch (sort) {
    case 'newest':
      return 'p.published_at DESC NULLS LAST, p.created_at DESC';
    case 'price-asc':
      return 'p.price_kobo ASC, p.name ASC';
    case 'price-desc':
      return 'p.price_kobo DESC, p.name ASC';
    case 'rating':
      return 'p.rating_avg DESC, p.rating_count DESC, p.name ASC';
    case 'best-selling':
      return `(
        SELECT COALESCE(SUM(oi.quantity), 0)
          FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.product_id = p.id
           AND o.payment_state IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
      ) DESC, p.rating_count DESC, p.name ASC`;
    case 'relevance':
    default:
      return relevance
        ? `${relevance} DESC, p.rating_count DESC, p.name ASC`
        : // With no search term, "relevance" means what the merchant promoted.
          'p.is_featured DESC, p.is_bestseller DESC, p.published_at DESC NULLS LAST';
  }
}

export async function searchProducts(input: SearchInput): Promise<ProductPage> {
  const { clauses, params, relevance } = await buildProductWhere(input);
  const where = clauses.join(' AND ');

  const offset = (input.page - 1) * input.perPage;
  const listParams = [...params, input.perPage, offset];
  const [countRows, rows] = await Promise.all([
    query<{ total: string }>(
      `SELECT count(*) AS total FROM products p WHERE ${where}`,
      params,
    ),
    query<ProductRow>(
      `SELECT ${PRODUCT_SELECT}
         FROM products p
         JOIN categories c ON c.id = p.category_id
        WHERE ${where}
        ORDER BY (${IN_STOCK_SQL}) DESC, ${orderBy(input.sort, relevance)}, p.id ASC
        LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams,
    ),
  ]);
  const total = Number(countRows[0]?.total ?? 0);

  return {
    items: rows.map(toSummary),
    total,
    page: input.page,
    perPage: input.perPage,
    pageCount: Math.max(1, Math.ceil(total / input.perPage)),
  };
}

/**
 * Facets for the filter panel, computed against the same filter set minus the
 * facet's own dimension — so choosing a category still shows the other
 * categories' counts, which is what makes a filter panel usable.
 */
export async function catalogueFacets(input: SearchInput): Promise<CatalogueFacets> {
  // The three facet aggregates are independent — each builds its own WHERE
  // (own clauses/params arrays) and reads only its own rows — so they run
  // concurrently instead of paying three sequential round-trips. Result
  // assembly below is unchanged. One behavioural note: previously the first
  // failing query prevented the later ones from running; now a rejection
  // still propagates to the caller, but sibling queries may already have
  // completed. No caller depends on which query fails first: every call
  // site lets a database error propagate identically (the readCatalogue
  // fallback covers only the unconfigured-database case, before any query
  // runs).
  const [priceRows, categoryRows, tagRows] = await Promise.all([
    (async () => {
      const priceBase = await buildProductWhere({ ...input, minPrice: undefined, maxPrice: undefined });
      return query<{
        min_price: string | null;
        max_price: string | null;
        rated: string;
      }>(
        `SELECT min(p.price_kobo) AS min_price, max(p.price_kobo) AS max_price,
            count(*) FILTER (WHERE p.rating_count > 0) AS rated
       FROM products p WHERE ${priceBase.clauses.join(' AND ')}`,
        priceBase.params,
      );
    })(),
    (async () => {
      const categoryBase = await buildProductWhere({ ...input, category: undefined });
      return query<{ id: string; name: string; slug: string; count: string }>(
        `SELECT c.id, c.name, c.slug, count(*) AS count
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE ${categoryBase.clauses.join(' AND ')}
      GROUP BY c.id, c.name, c.slug
      ORDER BY count DESC, c.name`,
        categoryBase.params,
      );
    })(),
    (async () => {
      const tagBase = await buildProductWhere({ ...input, tags: undefined });
      return query<{ tag: string; count: string }>(
        `SELECT tag, count(*) AS count
       FROM products p, unnest(p.tags) AS tag
      WHERE ${tagBase.clauses.join(' AND ')}
      GROUP BY tag
      ORDER BY count DESC, tag
      LIMIT 24`,
        tagBase.params,
      );
    })(),
  ]);

  const first = priceRows[0];
  return {
    minPriceKobo: first?.min_price ? koboFromDb(first.min_price, 'min price') : 0,
    maxPriceKobo: first?.max_price ? koboFromDb(first.max_price, 'max price') : 0,
    categories: categoryRows.map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      count: Number(row.count),
    })),
    tags: tagRows.map((row) => ({ tag: row.tag, count: Number(row.count) })),
    ratedProducts: Number(first?.rated ?? 0),
  };
}

/**
 * Record what was searched for, so the admin's "what people look for" panel and
 * its zero-result list report real queries. Failure to log must never fail a
 * search, so this swallows its own errors.
 */
export async function recordSearchQuery(
  term: string,
  resultsCount: number,
  userId: string | null,
): Promise<void> {
  const trimmed = term.trim();
  if (trimmed.length === 0 || trimmed.length > 120) return;
  try {
    await query(
      `INSERT INTO search_queries (query, normalised, results_count, user_id)
       VALUES ($1, lower($1), $2, $3)`,
      [trimmed, resultsCount, userId],
    );
  } catch (error) {
    console.error('[catalogue] search logging failed', (error as Error).message);
  }
}

export async function searchSuggestions(term: string, limit = 8): Promise<string[]> {
  const trimmed = term.trim();
  if (trimmed.length < 2) return [];
  const rows = await query<{ name: string }>(
    `SELECT p.name
       FROM products p
      WHERE p.status = 'PUBLISHED'
        AND (p.name ILIKE $1 || '%' OR p.name % $1)
      ORDER BY (p.name ILIKE $1 || '%') DESC, similarity(p.name, $1) DESC, p.rating_count DESC
      LIMIT $2`,
    [trimmed, limit],
  );
  return rows.map((row) => row.name);
}

/* ----------------------------------------------------------------- listings -- */

type Curation = 'featured' | 'bestseller' | 'new-arrival';

const CURATION_CLAUSE: Record<Curation, string> = {
  featured: 'p.is_featured',
  bestseller: 'p.is_bestseller',
  'new-arrival': 'p.is_new_arrival',
};

export async function listBestSellers(limit = 12): Promise<ProductSummary[]> {
  const rows = await query<ProductRow>(
    `SELECT ${PRODUCT_SELECT}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'PUBLISHED'
        AND EXISTS (
          SELECT 1
            FROM order_items oi
            JOIN orders o ON o.id = oi.order_id
           WHERE oi.product_id = p.id
             AND o.payment_state IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
             AND oi.quantity > 0
        )
        AND ${IN_STOCK_SQL}
      ORDER BY (
        SELECT COALESCE(SUM(oi.quantity), 0)
          FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE oi.product_id = p.id
           AND o.payment_state IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
      ) DESC, p.rating_count DESC, p.published_at DESC NULLS LAST
      LIMIT $1`,
    [limit],
  );
  return rows.map(toSummary);
}

export async function listFreeDeliveryPicks(limit = 12): Promise<ProductSummary[]> {
  const rows = await query<ProductRow>(
    `SELECT ${PRODUCT_SELECT}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'PUBLISHED'
        AND EXISTS (
          SELECT 1 FROM unnest(p.tags) AS tag
           WHERE lower(tag) = 'free-delivery'
        )
        AND ${IN_STOCK_SQL}
      ORDER BY p.is_featured DESC, p.rating_count DESC, p.published_at DESC NULLS LAST
      LIMIT $1`,
    [limit],
  );
  return rows.map(toSummary);
}

export async function listTopPicks(limit = 12): Promise<ProductSummary[]> {
  const rows = await query<ProductRow>(
    `SELECT ${PRODUCT_SELECT}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'PUBLISHED' AND p.rating_count > 0
        AND ${IN_STOCK_SQL}
      ORDER BY p.rating_avg DESC, p.rating_count DESC,
               (
                 SELECT COALESCE(SUM(oi.quantity), 0)
                   FROM order_items oi JOIN orders o ON o.id = oi.order_id
                  WHERE oi.product_id = p.id
                    AND o.payment_state IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
               ) DESC
      LIMIT $1`,
    [limit],
  );
  return rows.map(toSummary);
}

export async function listLightningDeals(limit = 12): Promise<ProductSummary[]> {
  const rows = await query<ProductRow>(
    `SELECT ${PRODUCT_SELECT}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'PUBLISHED'
        AND p.deal_ends_at > now()
        AND p.compare_at_kobo IS NOT NULL
        AND p.compare_at_kobo > p.price_kobo
        AND ${IN_STOCK_SQL}
      ORDER BY p.deal_ends_at ASC, p.rating_count DESC
      LIMIT $1`,
    [limit],
  );
  return rows.map(toSummary);
}

export async function listRecommendedProducts(
  page = 1,
  perPage = 20,
): Promise<ProductPage> {
  const safePage = Math.max(1, Math.min(page, 500));
  const safePerPage = Math.max(1, Math.min(perPage, 60));
  const offset = (safePage - 1) * safePerPage;
  const countRows = await query<{ total: string }>(
    `SELECT count(*) AS total FROM products p WHERE p.status = 'PUBLISHED' AND ${IN_STOCK_SQL}`,
  );
  const total = Number(countRows[0]?.total ?? 0);
  const rows = await query<ProductRow>(
    `SELECT ${PRODUCT_SELECT}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'PUBLISHED' AND ${IN_STOCK_SQL}
      ORDER BY p.is_featured DESC, p.is_new_arrival DESC,
               (
                 SELECT COALESCE(SUM(oi.quantity), 0)
                   FROM order_items oi JOIN orders o ON o.id = oi.order_id
                  WHERE oi.product_id = p.id
                    AND o.payment_state IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
               ) DESC, p.rating_count DESC, p.published_at DESC NULLS LAST
      LIMIT $1 OFFSET $2`,
    [safePerPage, offset],
  );
  return {
    items: rows.map(toSummary),
    total,
    page: safePage,
    perPage: safePerPage,
    pageCount: Math.max(1, Math.ceil(total / safePerPage)),
  };
}

export async function listCurated(curation: Curation, limit = 8): Promise<ProductSummary[]> {
  const rows = await query<ProductRow>(
    `SELECT ${PRODUCT_SELECT}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'PUBLISHED' AND ${CURATION_CLAUSE[curation]}
        AND ${IN_STOCK_SQL}
      ORDER BY p.published_at DESC NULLS LAST, p.created_at DESC
      LIMIT $1`,
    [limit],
  );
  return rows.map(toSummary);
}

/**
 * The newest published products in every department, in one round trip.
 *
 * The home page wants a "New in <department>" row per department. The obvious
 * way is a query per department, which on this page means eleven of them on
 * every request — it is `force-dynamic`, so there is no cache to hide behind.
 *
 * So this does it once. A recursive term maps every category to the top-level
 * department it ultimately sits under — products hang off leaves like `lace`,
 * not off `womens-fashion` — and `ROW_NUMBER` takes the newest few within each
 * of those departments. The caller gets a map keyed by department slug and
 * decides which rows are worth showing.
 *
 * Ordering matches `listCurated`: `published_at` first, falling back to
 * `created_at` for a row that was published before that column was recorded.
 */
export async function listNewestByDepartment(
  perDepartment = 8,
): Promise<Map<string, ProductSummary[]>> {
  const rows = await query<ProductRow & { root_slug: string }>(
    `WITH RECURSIVE roots AS (
         SELECT id, slug AS root_slug
           FROM categories
          WHERE parent_id IS NULL
         UNION ALL
         SELECT child.id, r.root_slug
           FROM categories child
           JOIN roots r ON child.parent_id = r.id
       ),
       ranked AS (
         SELECT ${PRODUCT_SELECT},
                roots.root_slug,
                ROW_NUMBER() OVER (
                  PARTITION BY roots.root_slug
                  ORDER BY p.published_at DESC NULLS LAST, p.created_at DESC, p.id ASC
                ) AS rn
           FROM products p
           JOIN categories c ON c.id = p.category_id
           JOIN roots ON roots.id = p.category_id
          WHERE p.status = 'PUBLISHED' AND ${IN_STOCK_SQL}
       )
     SELECT * FROM ranked WHERE rn <= $1`,
    [perDepartment],
  );

  const byDepartment = new Map<string, ProductSummary[]>();
  for (const row of rows) {
    const existing = byDepartment.get(row.root_slug);
    if (existing) existing.push(toSummary(row));
    else byDepartment.set(row.root_slug, [toSummary(row)]);
  }
  return byDepartment;
}

export async function listProductsByCategory(
  categorySlug: string,
  limit = 8,
): Promise<ProductSummary[]> {
  const rows = await query<ProductRow>(
    `SELECT ${PRODUCT_SELECT}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'PUBLISHED'
        AND p.category_id IN (
          WITH RECURSIVE tree AS (
            SELECT id FROM categories WHERE slug = $1
            UNION ALL
            SELECT ch.id FROM categories ch JOIN tree t ON ch.parent_id = t.id
          ) SELECT id FROM tree
        )
      ORDER BY p.is_featured DESC, p.rating_count DESC, p.created_at DESC
      LIMIT $2`,
    [categorySlug, limit],
  );
  return rows.map(toSummary);
}

/* ------------------------------------------------------------------ detail -- */

export async function getProductBySlug(slug: string): Promise<ProductDetail | null> {
  const row = await queryMaybe<
    ProductRow & {
      description: string | null;
      specifications: Record<string, unknown>;
      dimensions: Record<string, unknown> | null;
      weight_grams: number | null;
      seo_title: string | null;
      seo_description: string | null;
      shipping_info: string | null;
      return_info: string | null;
      available_quantity: string | null;
      low_stock: boolean | null;
    }
  >(
    `SELECT ${PRODUCT_SELECT},
            p.description, p.specifications, p.dimensions, p.weight_grams,
            p.seo_title, p.seo_description, p.shipping_info, p.return_info,
            (
              SELECT CASE WHEN bool_and(NOT i.track_inventory) THEN NULL
                          ELSE greatest(0, sum(i.quantity - i.reserved))::text END
                FROM inventory i WHERE i.product_id = p.id
            ) AS available_quantity,
            (
              SELECT bool_or(i.track_inventory AND i.quantity - i.reserved > 0
                             AND i.quantity - i.reserved <= i.low_stock_threshold)
                FROM inventory i WHERE i.product_id = p.id
            ) AS low_stock
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.slug = $1 AND p.status = 'PUBLISHED'`,
    [slug],
  );

  if (!row) return null;

  const [images, variants, path] = await Promise.all([
    productImages(row.id),
    productVariants(row.id, koboFromDb(row.price_kobo, 'price')),
    categoryPathSlugs(row.category_id),
  ]);

  return {
    ...toSummary(row),
    description: row.description,
    specifications: row.specifications ?? {},
    dimensions: row.dimensions,
    weightGrams: row.weight_grams,
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    shippingInfo: row.shipping_info,
    returnInfo: row.return_info,
    images,
    variants,
    availableQuantity: row.available_quantity === null ? null : Number(row.available_quantity),
    lowStock: row.low_stock === true,
    categoryPathSlugs: path,
  };
}

async function productImages(productId: string): Promise<ProductImage[]> {
  const rows = await query<{
    media_id: string;
    cid: string;
    mime_type: string;
    alt_text: string | null;
    position: number;
    width: number | null;
    height: number | null;
  }>(
    `SELECT pm.media_id, m.cid, m.mime_type, coalesce(pm.alt_text, m.alt_text) AS alt_text,
            pm.position, m.width, m.height
       FROM product_media pm JOIN media_assets m ON m.id = pm.media_id
      WHERE pm.product_id = $1 AND m.status = 'READY' AND m.visibility = 'PUBLIC'
      ORDER BY pm.position, m.created_at`,
    [productId],
  );
  return rows.map((row) => ({
    mediaId: row.media_id,
    cid: row.cid,
    mimeType: row.mime_type,
    altText: row.alt_text,
    position: row.position,
    width: row.width,
    height: row.height,
  }));
}

async function productVariants(productId: string, productPriceKobo: number): Promise<ProductVariant[]> {
  const rows = await query<{
    id: string;
    sku: string;
    name: string;
    options: Record<string, unknown>;
    price_kobo: string | null;
    compare_at_kobo: string | null;
    available_quantity: string | null;
    tracked: boolean | null;
    image_cid: string | null;
  }>(
    `SELECT v.id, v.sku, v.name, v.options, v.price_kobo, v.compare_at_kobo,
            (SELECT greatest(0, i.quantity - i.reserved)::text
               FROM inventory i WHERE i.variant_id = v.id) AS available_quantity,
            (SELECT i.track_inventory FROM inventory i WHERE i.variant_id = v.id) AS tracked,
            (SELECT m.cid
               FROM product_variant_media pvm
               JOIN media_assets m ON m.id = pvm.media_id
              WHERE pvm.variant_id = v.id
                AND m.visibility = 'PUBLIC'
                AND m.mime_type LIKE 'image/%'
              ORDER BY pvm.position, m.created_at
              LIMIT 1) AS image_cid
       FROM product_variants v
      WHERE v.product_id = $1 AND v.is_active
      ORDER BY v.name`,
    [productId],
  );

  return rows.map((row) => {
    const tracked = row.tracked !== false;
    const available = row.available_quantity === null ? null : Number(row.available_quantity);
    return {
      id: row.id,
      sku: row.sku,
      name: row.name,
      options: row.options ?? {},
      imageCid: row.image_cid,
      priceKobo: row.price_kobo === null ? productPriceKobo : koboFromDb(row.price_kobo, 'variant price'),
      compareAtKobo:
        row.compare_at_kobo === null ? null : koboFromDb(row.compare_at_kobo, 'variant compare at'),
      inStock: !tracked || (available ?? 0) > 0,
      availableQuantity: tracked ? available : null,
    };
  });
}

async function categoryPathSlugs(categoryId: string): Promise<string[]> {
  const rows = await query<{ slug: string; depth: number }>(
    `WITH RECURSIVE up AS (
       SELECT id, parent_id, slug, 0 AS depth FROM categories WHERE id = $1
       UNION ALL
       SELECT c.id, c.parent_id, c.slug, up.depth + 1
         FROM categories c JOIN up ON up.parent_id = c.id
     )
     SELECT slug, depth FROM up ORDER BY depth DESC`,
    [categoryId],
  );
  return rows.map((row) => row.slug);
}

/**
 * Related products: same category first, then products sharing tags. Excludes
 * the product itself and anything out of stock, because a "you may also like"
 * row full of unavailable items is worse than a shorter row.
 */
export async function relatedProducts(
  productId: string,
  categoryId: string,
  tags: string[],
  limit = 8,
): Promise<ProductSummary[]> {
  const rows = await query<ProductRow>(
    `SELECT ${PRODUCT_SELECT}
       FROM products p JOIN categories c ON c.id = p.category_id
      WHERE p.status = 'PUBLISHED'
        AND p.id <> $1
        AND (p.category_id = $2 OR p.tags && $3::text[])
        AND EXISTS (
          SELECT 1 FROM inventory i
           WHERE i.product_id = p.id
             AND (i.track_inventory = false OR i.allow_backorder = true
                  OR i.quantity - i.reserved > 0)
        )
      ORDER BY (p.category_id = $2) DESC,
               cardinality(ARRAY(SELECT unnest(p.tags) INTERSECT SELECT unnest($3::text[]))) DESC,
               p.rating_count DESC
      LIMIT $4`,
    [productId, categoryId, tags, limit],
  );
  return rows.map(toSummary);
}

/** Resolve a product+variant to its authoritative current price, in kobo. */
export interface PricedLine {
  productId: string;
  variantId: string | null;
  /**
   * The product's category. Carried here because promotions can be scoped to
   * categories, and the pure quote calculator must be able to decide eligibility
   * without a second database round trip.
   */
  categoryId: string;
  sku: string;
  productName: string;
  variantName: string | null;
  unitPriceKobo: number;
  /**
   * The pre-sale price, when this item is discounted. Null when it is not on
   * sale. Drives the struck-through "was" price and the "you saved" line; never
   * used as the charged price.
   */
  compareAtKobo: number | null;
  imageCid: string | null;
  requiresQuote: boolean;
  inventoryId: string | null;
  trackInventory: boolean;
  allowBackorder: boolean;
  availableQuantity: number;
}

/**
 * The single source of truth for what a cart line costs.
 *
 * Checkout calls this and uses what it returns. The client's opinion about price
 * is never consulted — there is no parameter here through which it could be.
 */
export async function priceLines(
  lines: readonly { productId: string; variantId: string | null; quantity: number }[],
): Promise<PricedLine[]> {
  if (lines.length === 0) return [];

  const productIds = [...new Set(lines.map((line) => line.productId))];
  const rows = await query<{
    product_id: string;
    variant_id: string | null;
    category_id: string;
    sku: string;
    product_name: string;
    variant_name: string | null;
    unit_price_kobo: string;
    compare_at_kobo: string | null;
    image_cid: string | null;
    requires_quote: boolean;
    inventory_id: string | null;
    track_inventory: boolean | null;
    allow_backorder: boolean | null;
    available_quantity: string | null;
  }>(
    `SELECT p.id AS product_id,
            v.id AS variant_id,
            p.category_id,
            coalesce(v.sku, p.sku) AS sku,
            p.name AS product_name,
            v.name AS variant_name,
            coalesce(v.price_kobo, p.price_kobo)::text AS unit_price_kobo,
            -- The compare-at must belong to whichever row supplied the price. A
            -- variant that sets its own price but no compare-at is simply not on
            -- sale; inheriting the product's compare-at there would invent a
            -- discount that does not exist.
            (CASE WHEN v.price_kobo IS NOT NULL
                  THEN v.compare_at_kobo
                  ELSE p.compare_at_kobo END)::text AS compare_at_kobo,
            (
              SELECT m.cid FROM product_media pm JOIN media_assets m ON m.id = pm.media_id
               WHERE pm.product_id = p.id AND m.status = 'READY' AND m.mime_type LIKE 'image/%'
               ORDER BY pm.position LIMIT 1
            ) AS image_cid,
            p.requires_quote,
            i.id AS inventory_id,
            i.track_inventory,
            i.allow_backorder,
            greatest(0, coalesce(i.quantity, 0) - coalesce(i.reserved, 0))::text AS available_quantity
       FROM products p
       LEFT JOIN product_variants v ON v.product_id = p.id AND v.is_active
       LEFT JOIN inventory i
              ON i.product_id = p.id
             AND (i.variant_id = v.id OR (i.variant_id IS NULL AND v.id IS NULL))
      WHERE p.id = ANY($1::uuid[]) AND p.status = 'PUBLISHED'`,
    [productIds],
  );

  const priced: PricedLine[] = [];
  for (const line of lines) {
    const match = rows.find(
      (row) => row.product_id === line.productId && row.variant_id === line.variantId,
    );
    if (!match) continue; // Unpublished or removed; the caller reports it as unavailable.

    const unitPriceKobo = koboFromDb(match.unit_price_kobo, 'unit price');
    // Only a genuinely higher former price is a sale. The per-row CHECK
    // constraint enforces compare_at >= price, but this is the one place a
    // variant price and a product compare-at could ever meet, so the comparison
    // is made here rather than assumed.
    const compareAt =
      match.compare_at_kobo === null
        ? null
        : koboFromDb(match.compare_at_kobo, 'compare-at price');

    priced.push({
      productId: match.product_id,
      variantId: match.variant_id,
      categoryId: match.category_id,
      sku: match.sku,
      productName: match.product_name,
      variantName: match.variant_name,
      unitPriceKobo,
      compareAtKobo: compareAt !== null && compareAt > unitPriceKobo ? compareAt : null,
      imageCid: match.image_cid,
      requiresQuote: match.requires_quote,
      inventoryId: match.inventory_id,
      trackInventory: match.track_inventory !== false,
      allowBackorder: match.allow_backorder === true,
      availableQuantity: Number(match.available_quantity ?? '0'),
    });
  }
  return priced;
}
