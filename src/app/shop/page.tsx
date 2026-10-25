import type { Metadata } from 'next';

import { EmptyState } from '@/components/EmptyState';
import { FilterPanel, SortBar } from '@/components/FilterPanel';
import { Pagination } from '@/components/Pagination';
import { ProductCard } from '@/components/ProductCard';
import { hasActiveFilters, parseBrowseParams, sortOptionsFor, type RawSearchParams } from '@/lib/browse';
import { catalogueFacets, searchProducts, type CatalogueFacets, type ProductPage } from '@/server/catalogue';
import { query } from '@/lib/db';
import { currentUser } from '@/server/session';
import { getWishlistMembership } from '@/server/wishlist';
import { readCatalogue } from '@/server/health';

import styles from '@/styles/browse.module.css';

export const metadata: Metadata = {
  title: 'Shop everything',
  description:
    'Browse kitchens, bedroom, décor, fashion, electronics and more. Prices in naira, delivered across Nigeria.',
};

/**
 * Results depend entirely on the query string and on live stock, so there is
 * nothing here worth caching between requests.
 */
export const dynamic = 'force-dynamic';

const NO_RESULTS: ProductPage = { items: [], total: 0, page: 1, perPage: 24, pageCount: 1 };
const NO_FACETS: CatalogueFacets = { minPriceKobo: 0, maxPriceKobo: 0, categories: [], tags: [], ratedProducts: 0 };

const PATH = '/shop';

export default async function ShopPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const input = parseBrowseParams(await searchParams);

  // One round trip for the page of products, one for the facet counts. They do
  // not depend on each other, so they go together.
  const [results, facets] = await Promise.all([
    readCatalogue(NO_RESULTS, () => searchProducts(input)),
    readCatalogue(NO_FACETS, () => catalogueFacets(input)),
  ]);

  if (input.q) {
    try {
      const user = await currentUser();
      await query(`INSERT INTO search_queries (query, normalised, results_count, user_id) VALUES ($1,$2,$3,$4)`, [input.q, input.q.trim().toLowerCase(), results.total, user?.id ?? null]);
    } catch (error) {
      console.warn('[search] telemetry write failed', error instanceof Error ? error.message : 'unknown');
    }
  }

  const wishlist = results.items.length > 0 ? await getWishlistMembership() : null;
  const filtered = hasActiveFilters(input);
  const heading = input.q ? `Results for “${input.q}”` : 'Shop everything';

  return (
    <div className={`uk-container ${styles.page}`}>
      <header className={styles.header}>
        <h1 className={styles.title}>{heading}</h1>
        {input.q ? null : (
          <p className={styles.lede}>
            Every department, one grid. Filter by price, availability and finish — or search for
            something specific.
          </p>
        )}
      </header>

      <div className={styles.layout}>
        {/* Two renderings of one control. On a phone the filters collapse into
            a disclosure so the products stay above the fold; from tablet up
            they are a permanent rail. Duplicated markup rather than a client
            component, because a `<details>` needs no JavaScript to work. */}
        <details className={styles.filterDisclosure}>
          <summary className={styles.filterSummary}>
            Filter &amp; sort
            {filtered ? <span className={styles.filterDot} aria-label="filters applied" /> : null}
          </summary>
          <div className={styles.filterDisclosureBody}>
            <FilterPanel path={PATH} input={input} facets={facets} />
          </div>
        </details>

        <aside className={styles.rail} aria-label="Product filters">
          <FilterPanel path={PATH} input={input} facets={facets} />
        </aside>

        <section className={styles.results} aria-label="Products">
          <SortBar
            path={PATH}
            input={input}
            options={sortOptionsFor(input, facets)}
            total={results.total}
          />

          {results.items.length ? (
            <>
              <ul className={styles.grid}>
                {results.items.map((product, index) => (
                  <li key={product.id}>
                    <ProductCard
                      product={product}
                      priority={index < 4}
                      sizes="(min-width: 64rem) 22rem, (min-width: 48rem) 30vw, 45vw"
                      wishlist={wishlist ? { signedIn: wishlist.signedIn, isSaved: wishlist.productIds.has(product.id) } : undefined}
                    />
                  </li>
                ))}
              </ul>

              <Pagination
                path={PATH}
                input={input}
                page={results.page}
                pageCount={results.pageCount}
              />
            </>
          ) : (
            <NoResults query={input.q} filtered={filtered} />
          )}
        </section>
      </div>
    </div>
  );
}

/**
 * Three different dead ends need three different ways out: a search that
 * matched nothing, filters that excluded everything, and an empty catalogue.
 * "No products found" for all three tells the visitor nothing they can act on.
 */
function NoResults({ query, filtered }: { query: string | undefined; filtered: boolean }) {
  if (query) {
    return (
      <EmptyState
        title={`Nothing matched “${query}”`}
        description={
          filtered
            ? 'Try a different spelling, or clear the filters to widen the search.'
            : 'Try a different spelling, a broader term, or browse by department.'
        }
        actionHref={filtered ? `/shop?q=${encodeURIComponent(query)}` : '/shop'}
        actionLabel={filtered ? 'Clear filters' : 'Browse everything'}
      />
    );
  }

  if (filtered) {
    return (
      <EmptyState
        title="No items match those filters"
        description="Widen the price range or clear a filter to see more."
        actionHref="/shop"
        actionLabel="Clear filters"
      />
    );
  }

  return (
    <EmptyState
      title="Nothing here yet"
      description="This department is being stocked. In the meantime, tell us what you are looking for and we will source it."
      actionHref="/kitchen-design"
      actionLabel="Request a design"
    />
  );
}
