import Link from 'next/link';

import { ProductGrid } from '@/components/ProductGrid';
import { RecommendedGrid } from '@/components/RecommendedGrid';
import { SiteFooter } from '@/components/SiteFooter';
import { CategoryIllustration } from '@/components/CategoryIllustration';
import { CATEGORY_TAXONOMY } from '@/lib/taxonomy';
import {
  listBestSellers,
  listCategories,
  listInStockCategoryCounts,
  listRecommendedProducts,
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
  const [categories, inStockCounts, bestSellers, recommendations] = await Promise.all([
    readCatalogue(NO_CATEGORIES, () => listCategories()),
    readInStockCountsSafely(),
    readCatalogue(NO_PRODUCTS, () => listBestSellers(12)),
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
              <h1>You need a <em>new kitchen?</em></h1>
              <p>Kitchen, bedroom, décor, fashion, electronics and everyday pieces — priced in naira and delivered across Nigeria.</p>
              <Link href="/shop" className={styles.leadSearch}>
                <span className={styles.leadSearchText}>Enter a delivery address</span>
                <span className={styles.leadSearchButton}>Shop now</span>
              </Link>
            </div>
          </div>
          <img className={styles.heroArt} src="/images/hero-kitchen.svg" alt="" aria-hidden="true" />
        </div>
      </section>

      {departments.length > 0 ? (
        <section className={styles.departments} aria-labelledby="departments-title">
          <div className="uk-container">
            <div className={styles.sectionHead}>
              <h2 id="departments-title">What’s in store?</h2>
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

      <section className={styles.features}>
        <div className="uk-container">
          <ul className={styles.featureGrid}>
            <li className={styles.featureCard}>
              <img src="/images/feature-delivery.svg" alt="" aria-hidden="true" />
              <h3>Fast delivery</h3>
              <p>Order from anywhere in Nigeria and get it to your door — delivery is quoted by state at checkout, before you pay.</p>
            </li>
            <li className={styles.featureCard}>
              <img src="/images/feature-kitchen.svg" alt="" aria-hidden="true" />
              <h3>Everything for your kitchen</h3>
              <p>Cookware, appliances, cabinets and fitted pieces in one store — priced in naira, no dollar surprises.</p>
            </li>
            <li className={styles.featureCard}>
              <img src="/images/feature-home.svg" alt="" aria-hidden="true" />
              <h3>More than kitchens</h3>
              <p>Bedroom, décor, fashion and electronics too — the whole home, in one checkout.</p>
            </li>
          </ul>
        </div>
      </section>

      <section className={styles.catalogueSections}>
        <div className="uk-container">
          {bestSellers.length ? (
            <ProductGrid title="Customer picks" products={bestSellers} href="/shop?sort=best-selling" hrefLabel="View best sellers" />
          ) : recommendations.items.length ? (
            <section className={styles.recommended} aria-labelledby="recommended-title">
              <div className={styles.sectionHead}>
                <h2 id="recommended-title">Recommended for you</h2>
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

      <section className={styles.steps}>
        <div className="uk-container">
          <h2>Get started in 3</h2>
          <ol className={styles.stepGrid}>
            <li className={styles.stepCard}>
              <span className={styles.stepNumber}>1</span>
              <h3>Browse &amp; pick</h3>
              <p>Shop the departments and add your pieces to the cart.</p>
            </li>
            <li className={styles.stepCard}>
              <span className={styles.stepNumber}>2</span>
              <h3>Pay in naira</h3>
              <p>Check out online — delivery for your state is shown before you pay.</p>
            </li>
            <li className={styles.stepCard}>
              <span className={styles.stepNumber}>3</span>
              <h3>We deliver</h3>
              <p>Your receipt carries your order number — track it to your doorstep.</p>
            </li>
          </ol>
        </div>
      </section>

      <section className={styles.promo}>
        <div className="uk-container">
          <div className={styles.promoCard}>
            <div className={styles.promoText}>
              <h2>From our store to your door</h2>
              <p>Pots, cookware and home pieces delivered across Nigeria — priced in naira and tracked from checkout to your doorstep.</p>
              <Link href="/shop" className={styles.promoCta}>Start shopping</Link>
            </div>
            <img className={styles.promoArt} src="/images/delivery-rider.svg" alt="" aria-hidden="true" />
          </div>
        </div>
      </section>

      <section className={styles.appPromo}>
        <div className="uk-container">
          <div className={styles.appCard}>
            <img className={styles.appArt} src="/images/app-phone.svg" alt="" aria-hidden="true" />
            <div className={styles.appText}>
              <h2>Place your order in seconds</h2>
              <p>The full store in your pocket — browse, pay in naira and track your order from one place.</p>
              <Link href="/shop" className={styles.appCta}>Start shopping</Link>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.join}>
        <div className="uk-container">
          <h2>Let’s do it together</h2>
          <ul className={styles.joinGrid}>
            <li className={styles.joinCard}>
              <img src="/images/hero-kitchen.svg" alt="" aria-hidden="true" />
              <h3>Start selling</h3>
              <p>Make or sell kitchen and home pieces? Talk to us about reaching customers on Unique Kitchen.</p>
              <Link href="/contact">Talk to us →</Link>
            </li>
            <li className={styles.joinCard}>
              <img src="/images/delivery-rider.svg" alt="" aria-hidden="true" />
              <h3>Deliver with us</h3>
              <p>Ride or run deliveries in your city? Get in touch and let’s talk about working together.</p>
              <Link href="/contact">Get in touch →</Link>
            </li>
            <li className={styles.joinCard}>
              <img src="/images/feature-delivery.svg" alt="" aria-hidden="true" />
              <h3>Track your order</h3>
              <p>Already ordered? Follow your delivery with the order number on your receipt.</p>
              <Link href="/track">Track it →</Link>
            </li>
          </ul>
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
