import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { Breadcrumbs, type Crumb } from '@/components/Breadcrumbs';
import { EmptyState } from '@/components/EmptyState';
import { FilterPanel, SortBar } from '@/components/FilterPanel';
import { Pagination } from '@/components/Pagination';
import { ProductCard } from '@/components/ProductCard';
import { hasActiveFilters, parseBrowseParams, sortOptionsFor, type RawSearchParams } from '@/lib/browse';
import { categoryPath, findCategory } from '@/lib/taxonomy';
import {
  catalogueFacets,
  listCategories,
  searchProducts,
  type CatalogueFacets,
  type CategorySummary,
  type ProductPage,
} from '@/server/catalogue';
import { readCatalogue } from '@/server/health';
import { getWishlistMembership } from '@/server/wishlist';

import styles from '@/styles/browse.module.css';

export const dynamic = 'force-dynamic';

const NO_RESULTS: ProductPage = { items: [], total: 0, page: 1, perPage: 24, pageCount: 1 };
const NO_FACETS: CatalogueFacets = { minPriceKobo: 0, maxPriceKobo: 0, categories: [], tags: [], ratedProducts: 0 };
const NO_CATEGORIES: CategorySummary[] = [];

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<RawSearchParams>;
}

/**
 * The department's name and blurb, from the database when it is there and from
 * the seed taxonomy when it is not.
 *
 * The header links to all eleven departments from the taxonomy, so those links
 * have to resolve on a deployment whose catalogue has not been seeded yet. The
 * page then renders its real chrome with an empty product grid, which is the
 * truth, rather than a 404, which is not.
 */
async function resolveCategory(slug: string) {
  const [fromDb, all] = await Promise.all([
    readCatalogue<CategorySummary | null>(null, async () =>
      (await listCategories()).find((category) => category.slug === slug) ?? null,
    ),
    readCatalogue(NO_CATEGORIES, () => listCategories()),
  ]);

  const seed = findCategory(slug);
  if (!fromDb && !seed) return null;

  const children = fromDb
    ? all.filter((category) => category.parentId === fromDb.id)
    : (seed?.children ?? []).map<CategorySummary>((child, index) => ({
        id: child.slug,
        parentId: slug,
        name: child.name,
        slug: child.slug,
        description: child.description,
        imageCid: null,
        position: index,
        productCount: 0,
      }));

  return {
    name: fromDb?.name ?? seed?.name ?? slug,
    description: fromDb?.description ?? seed?.description ?? null,
    children,
  };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = await resolveCategory(slug);
  // Belt and braces alongside `layout.tsx`, which is what holds the 404 status
  // open on a segment that has a `loading.tsx`. See the note there.
  if (!category) notFound();

  return {
    title: category.name,
    description: category.description ?? `Shop ${category.name} at Unique Kitchen.`,
  };
}

export default async function CategoryPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  const category = await resolveCategory(slug);
  if (!category) notFound();

  // The slug in the path wins over anything in the query string: this page is
  // the category, so `?category=` cannot be used to browse a different one.
  const input = { ...parseBrowseParams(await searchParams), category: slug };
  const path = `/c/${slug}`;

  const [results, facets] = await Promise.all([
    readCatalogue(NO_RESULTS, () => searchProducts(input)),
    readCatalogue(NO_FACETS, () => catalogueFacets(input)),
  ]);

  const wishlist = results.items.length > 0 ? await getWishlistMembership() : null;

  const trail: Crumb[] = [
    { label: 'Shop', href: '/shop' },
    ...categoryPath(slug).map((node) => ({ label: node.name, href: `/c/${node.slug}` })),
  ];
  if (trail.length === 1) trail.push({ label: category.name, href: path });

  return (
    <div className={`uk-container ${styles.page}`}>
      <div className={styles.breadcrumbRow}>
        <Breadcrumbs trail={trail} />
      </div>

      <header className={styles.header}>
        <h1 className={styles.title}>{category.name}</h1>
        {category.description ? <p className={styles.lede}>{category.description}</p> : null}
      </header>

      {category.children.length ? (
        <nav className={styles.children} aria-label={`Inside ${category.name}`}>
          <ul>
            {category.children.map((child) => (
              <li key={child.slug}>
                <Link className={styles.chip} href={`/c/${child.slug}`}>
                  {child.name}
                  {child.productCount > 0 ? (
                    <span className={styles.chipCount}>{child.productCount}</span>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      <div className={styles.layout}>
        <details className={styles.filterDisclosure}>
          <summary className={styles.filterSummary}>
            Filter &amp; sort
            {hasActiveFilters({ ...input, category: undefined }) ? (
              <span className={styles.filterDot} aria-label="filters applied" />
            ) : null}
          </summary>
          <div className={styles.filterDisclosureBody}>
            <FilterPanel path={path} input={input} facets={facets} lockCategory />
          </div>
        </details>

        <aside className={styles.rail} aria-label="Product filters">
          <FilterPanel path={path} input={input} facets={facets} lockCategory />
        </aside>

        <section className={styles.results} aria-label={`${category.name} products`}>
          <SortBar path={path} input={input} options={sortOptionsFor(input, facets)} total={results.total} />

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
              <Pagination path={path} input={input} page={results.page} pageCount={results.pageCount} />
            </>
          ) : hasActiveFilters({ ...input, category: undefined }) ? (
            <EmptyState
              title="No items match those filters"
              description={`Nothing in ${category.name} fits that combination. Widen the price range or clear a filter.`}
              actionHref={path}
              actionLabel="Clear filters"
            />
          ) : (
            <EmptyState
              title={`${category.name} is being stocked`}
              description="Nothing is listed in this department yet. Tell us what you are looking for and we will source or build it."
              actionHref="/kitchen-design"
              actionLabel="Request a design"
            />
          )}
        </section>
      </div>
    </div>
  );
}
