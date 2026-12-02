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
    <>
      <section className={styles.marketplaceLead}>
        <div className="uk-container">
          <div className={styles.leadRow}>
            <div>
              <p className="uk-eyebrow">Unique Kitchen marketplace</p>
              <h1>You need a <em>new kitchen?</em></h1>
              <p>Kitchen, bedroom, décor, fashion, electronics and everyday pieces — priced in naira and delivered across Nigeria.</p>
              <Link href="/shop" className={styles.leadSearch}>
                <span className={styles.leadSearchText}>Enter a delivery address</span>
                <span className={styles.leadSearchButton}>Shop now</span>
              </Link>
            </div>
            <div className={styles.leadActions}><p className={styles.designHint}>Need a fitted kitchen? Start with eight short questions.</p><Link href="/kitchen-design" className={styles.leadLink}>Design your kitchen <span aria-hidden="true">→</span></Link></div>
          </div>
          <img className={styles.heroArt} src="/images/hero-kitchen.svg" alt="" aria-hidden="true" />
        </div>
      </section>

      <MarketplaceBanner />
      <TrustStrip />

      <LightningDeals products={lightning} />

      {departments.length > 0 ? (
        <section className={styles.departments} aria-labelledby="departments-title">
          <div className="uk-container">
            <div className={styles.sectionHead}>
              <div>
                <p className="uk-eyebrow">
                  {departments.length} {departments.length === 1 ? 'department' : 'departments'}
                </p>
                <h2 id="departments-title">What’s in store?</h2>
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
      ) : null}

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
      <section className={styles.promo} aria-labelledby="promo-title">
        <div className="uk-container">
          <div className={styles.promoCard}>
            <div>
              <h2 id="promo-title">Need a fitted kitchen?</h2>
              <p>Answer eight short questions and get a measured concept and a written quote for your room.</p>
            </div>
            <Link href="/kitchen-design" className={styles.promoLink}>Start a design <span aria-hidden="true">→</span></Link>
            <img className={styles.promoArt} src="/images/delivery-rider.svg" alt="" aria-hidden="true" />
          </div>
        </div>
      </section>

      <section className={styles.faq} aria-labelledby="faq-title">
        <div className="uk-container">
          <h2 id="faq-title">Questions?</h2>
          <div className={styles.faqPanel}>
            {[
              {
                q: 'How is delivery charged?',
                a: 'Delivery is quoted by state at checkout, before you pay — so the total you see is the total you are charged.',
              },
              {
                q: 'How do I pay?',
                a: 'Pay online at checkout. Your order is only marked paid once the payment provider verifies it, never just because a page says so.',
              },
              {
                q: 'Can I check on my order afterwards?',
                a: 'Yes. Your receipt carries your order number and a QR code you can use to verify the order and follow its progress.',
              },
              {
                q: 'Do you design fitted kitchens?',
                a: 'Yes — start with the eight-question design brief and we come back with a measured concept and a written quote.',
              },
            ].map((item) => (
              <details key={item.q} className={styles.faqItem}>
                <summary>{item.q}</summary>
                <p className={styles.faqAnswer}><strong>Ans.</strong> {item.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
      <SiteFooter />
    </>
  );
}
