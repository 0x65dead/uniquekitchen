import Link from 'next/link';

import { TrustStrip } from '@/components/MarketplaceChrome';
import { MarketplaceBanner } from '@/components/MarketplaceBanner';
import { LightningDeals } from '@/components/LightningDeals';
import { ProductGrid } from '@/components/ProductGrid';
import { RecommendedGrid } from '@/components/RecommendedGrid';
import { SiteFooter } from '@/components/SiteFooter';
import { CategoryIllustration } from '@/components/CategoryIllustration';
import { CATEGORY_TAXONOMY } from '@/lib/taxonomy';
import {
  listBestSellers,
  listCategories,
  listInStockCategoryCounts,
  listFreeDeliveryPicks,
  listLightningDeals,
  listRecommendedProducts,
  listTopPicks,
  type CategorySummary,
  type ProductSummary,
} from '@/server/catalogue';
import { readCatalogue } from '@/server/health';

import styles from './marketplace-page.module.css';

export const dynamic = 'force-dynamic';

const NO_PRODUCTS: ProductSummary[] = [];
const NO_CATEGORIES: CategorySummary[] = [];
const NO_IN_STOCK_COUNTS = new Map<string, number>();
const MADE_TO_ORDER_DEPARTMENTS = new Set(['kitchens-cabinets']);
const NO_RECOMMENDATIONS = { items: NO_PRODUCTS, total: 0, page: 1, perPage: 20, pageCount: 1 };

async function readInStockCountsSafely(): Promise<Map<string, number> | null> {
  try {
    return await readCatalogue(NO_IN_STOCK_COUNTS, () => listInStockCategoryCounts());
  } catch (error) {
    console.error(
      '[home] in-stock department counts failed:',
      error instanceof Error ? error.message : 'Unknown error',
    );
    // Department counts are a visibility hint, never a reason to hide a tile.
    return null;
  }
}

export default async function HomePage() {
  const [categories, inStockCounts, lightning, bestSellers, freeDelivery, topPicks, recommendations] = await Promise.all([
    readCatalogue(NO_CATEGORIES, () => listCategories()),
    readInStockCountsSafely(),
    readCatalogue(NO_PRODUCTS, () => listLightningDeals(12)),
    readCatalogue(NO_PRODUCTS, () => listBestSellers(12)),
    readCatalogue(NO_PRODUCTS, () => listFreeDeliveryPicks(12)),
    readCatalogue(NO_PRODUCTS, () => listTopPicks(12)),
    readCatalogue(NO_RECOMMENDATIONS, () => listRecommendedProducts(1, 20)),
  ]);

  const bySlug = new Map(categories.map((category) => [category.slug, category]));
  const departments = CATEGORY_TAXONOMY.map((seed) => ({
    slug: seed.slug,
    name: seed.name,
    count: bySlug.get(seed.slug)?.productCount ?? 0,
    hasCategory: bySlug.has(seed.slug),
    inStockCount: inStockCounts?.get(seed.slug),
  })).filter((department) =>
    !department.hasCategory ||
    department.inStockCount === undefined ||
    department.inStockCount !== 0 ||
    MADE_TO_ORDER_DEPARTMENTS.has(department.slug),
  );

  return (
    <div className={styles.marketplaceHome}>
      <section className={styles.heroSection} aria-labelledby="home-hero-title">
        <div className="uk-container">
          <div className={styles.heroCard}>
            <div className={styles.heroCopy}>
              <p className={styles.heroEyebrow}>Unique Kitchen · Home & lifestyle</p>
              <h1 id="home-hero-title" className={styles.heroTitle}>
                Make your home
                <span>feel uniquely yours.</span>
              </h1>
              <p className={styles.heroText}>
                Discover fitted kitchens, bedroom furniture, room décor, fabrics and everyday home essentials — all in one place.
              </p>
              <div className={styles.heroActions}>
                <Link href="/shop" className={styles.heroPrimary}>
                  Explore the collection <span aria-hidden="true">→</span>
                </Link>
                <Link href="/kitchen-design" className={styles.heroSecondary}>
                  Design your kitchen
                </Link>
              </div>
              <ul className={styles.heroBenefits} aria-label="Shopping benefits">
                <li><span aria-hidden="true">✦</span> Made for Nigerian homes</li>
                <li><span aria-hidden="true">↗</span> Delivery across Nigeria</li>
                <li><span aria-hidden="true">✓</span> Secure checkout</li>
              </ul>
            </div>
            <div className={styles.heroVisual} role="img" aria-label="Warm contemporary kitchen interior">
              <div className={styles.heroPhoto} />
              <div className={styles.heroNote}>
                <span>Spaces that feel like you</span>
                <strong>Live beautifully.</strong>
              </div>
            </div>
          </div>
        </div>
      </section>

      {departments.length > 0 ? (
        <section className={styles.departments} aria-labelledby="departments-title">
          <div className="uk-container">
            <div className={styles.sectionHead}>
              <div>
                <p className="uk-eyebrow">Find your next favourite</p>
                <h2 id="departments-title">Shop by category</h2>
              </div>
              <Link href="/shop">View all categories <span aria-hidden="true">→</span></Link>
            </div>
            <ul className={styles.departmentGrid}>
              {departments.map((department) => (
                <li key={department.slug}>
                  <Link href={'/c/' + department.slug} className={styles.department}>
                    <span className={styles.departmentArt}>
                      <CategoryIllustration slug={department.slug} />
                    </span>
                    <span className={styles.departmentName}>{department.name}</span>
                    {department.count > 0 ? (
                      <span className={styles.departmentCount}>
                        {department.count.toLocaleString('en-NG')} items
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      <MarketplaceBanner />
      <LightningDeals products={lightning} />

      <section className={styles.catalogueSections} aria-label="Shop featured products">
        <div className="uk-container">
          <ProductGrid
            title="Customer favourites"
            products={bestSellers}
            href="/shop?sort=best-selling"
            hrefLabel="View best sellers"
          />
          <ProductGrid
            title="Free-delivery picks"
            products={freeDelivery}
            href="/shop?tags=free-delivery"
            hrefLabel="Explore free delivery"
          />
          <ProductGrid
            title="Top picks for your home"
            products={topPicks}
            href="/shop?sort=rating"
            hrefLabel="View top picks"
          />

          {recommendations.items.length ? (
            <section className={styles.recommended} aria-labelledby="recommended-title">
              <div className={styles.sectionHead}>
                <div>
                  <p className="uk-eyebrow">Keep discovering</p>
                  <h2 id="recommended-title">More to make home</h2>
                </div>
                <span>Explore more from our catalogue</span>
              </div>
              <RecommendedGrid
                initialProducts={recommendations.items}
                initialPage={recommendations.page}
                initialPageCount={recommendations.pageCount}
              />
            </section>
          ) : null}
        </div>
      </section>

      <TrustStrip />
      <SiteFooter />
    </div>
  );
}
