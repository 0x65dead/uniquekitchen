import Link from 'next/link';

import { CategoryChips } from '@/components/CategoryChips';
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
const NO_RECOMMENDATIONS = { items: NO_PRODUCTS, total: 0, page: 1, perPage: 20, pageCount: 1 };

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ loggedOut?: string }>;
}) {
  const { loggedOut } = await searchParams;
  const [categories, lightning, bestSellers, freeDelivery, topPicks, recommendations] = await Promise.all([
    readCatalogue(NO_CATEGORIES, () => listCategories()),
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
  }));

  return (
    <>
      {loggedOut === '1' ? (
        <div className={styles.logoutNotice} role="status">
          You have been logged out successfully.
        </div>
      ) : null}
      <section className={styles.marketplaceLead}>
        <div className="uk-container">
          <div className={styles.leadRow}>
            <div>
              <p className="uk-eyebrow">Unique Kitchen marketplace</p>
              <h1>Shop the home. <em>Simply.</em></h1>
              <p>Kitchen, bedroom, décor, fashion, electronics and everyday pieces — priced in naira and delivered across Nigeria.</p>
            </div>
            <div className={styles.leadActions}><p className={styles.designHint}>Need a fitted kitchen? Start with eight short questions.</p><Link href="/shop" className={styles.leadLink}>Browse all products <span aria-hidden="true">→</span></Link></div>
          </div>
          <CategoryChips />
        </div>
      </section>

      <MarketplaceBanner />
      <TrustStrip />

      <LightningDeals products={lightning} />

      <section className={styles.departments} aria-labelledby="departments-title">
        <div className="uk-container">
          <div className={styles.sectionHead}>
            <div>
              <p className="uk-eyebrow">11 departments</p>
              <h2 id="departments-title">Shop by department</h2>
            </div>
            <Link href="/shop">All products →</Link>
          </div>
          <ul className={styles.departmentGrid}>
            {departments.map((department) => (
              <li key={department.slug}>
                <Link href={'/c/' + department.slug} className={styles.department}>
                  <span className={styles.departmentArt}>
                    <CategoryIllustration slug={department.slug} />
                  </span>
                  <span className={styles.departmentName}>{department.name}</span>
                  {department.count > 0 ? <span className={styles.departmentCount}>{department.count.toLocaleString('en-NG')} items</span> : null}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className={styles.catalogueSections}>
        <div className="uk-container">
          <ProductGrid title="Customer picks" products={bestSellers} href="/shop?sort=best-selling" hrefLabel="View best sellers" />
          <ProductGrid title="Free-delivery picks" products={freeDelivery} href="/shop?tags=free-delivery" hrefLabel="View free delivery" />
          <ProductGrid title="Top picks" products={topPicks} href="/shop?sort=rating" hrefLabel="View top rated" />

          {recommendations.items.length ? (
            <section className={styles.recommended} aria-labelledby="recommended-title">
              <div className={styles.sectionHead}>
                <div>
                  <p className="uk-eyebrow">Keep discovering</p>
                  <h2 id="recommended-title">Recommended for you</h2>
                </div>
                <span>More products load as you browse</span>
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
      <SiteFooter />
    </>
  );
}
