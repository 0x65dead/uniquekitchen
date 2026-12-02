import Link from 'next/link';

import { ProductGrid } from '@/components/ProductGrid';
import { RecentlyViewed } from '@/components/RecentlyViewed';
import { RecommendedGrid } from '@/components/RecommendedGrid';
import { SiteFooter } from '@/components/SiteFooter';
import {
  listBestSellers,
  listRecommendedProducts,
  type ProductSummary,
} from '@/server/catalogue';
import { readCatalogue } from '@/server/health';

import styles from './marketplace-page.module.css';

export const dynamic = 'force-dynamic';

const NO_PRODUCTS: ProductSummary[] = [];
const NO_RECOMMENDATIONS = { items: NO_PRODUCTS, total: 0, page: 1, perPage: 20, pageCount: 1 };

export default async function HomePage() {
  const [bestSellers, recommendations] = await Promise.all([
    readCatalogue(NO_PRODUCTS, () => listBestSellers(12)),
    readCatalogue(NO_RECOMMENDATIONS, () => listRecommendedProducts(1, 20)),
  ]);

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
          <img className={`${styles.heroSpot} ${styles.spotA}`} src="/images/float-pot.svg" alt="" aria-hidden="true" />
          <img className={`${styles.heroSpot} ${styles.spotB}`} src="/images/float-pan.svg" alt="" aria-hidden="true" />
          <img className={`${styles.heroSpot} ${styles.spotC}`} src="/images/float-whisk.svg" alt="" aria-hidden="true" />
          <img className={`${styles.heroSpot} ${styles.spotD}`} src="/images/float-star.svg" alt="" aria-hidden="true" />
          <img className={styles.heroArt} src="/images/scene-hero.svg" alt="" aria-hidden="true" />
        </div>
      </section>

      <div className={styles.ticker} aria-hidden="true">
        <div className={styles.tickerTrack}>
          {[0, 1].map((copy) => (
            <span key={copy} className={styles.tickerChunk}>
              <span>Delivered across Nigeria</span><span>✦</span>
              <span>Pay in naira</span><span>✦</span>
              <span>Track your order live</span><span>✦</span>
              <span>Cookware, décor &amp; more</span><span>✦</span>
              <span>Prices shown before you pay</span><span>✦</span>
            </span>
          ))}
        </div>
      </div>

      <section className={styles.features}>
        <div className="uk-container">
          <ul className={styles.featureGrid}>
            <li className={styles.featureCard}>
              <img src="/images/scene-rider.svg" alt="" aria-hidden="true" />
              <h3>Fast delivery</h3>
              <p>Order from anywhere in Nigeria and get it to your door — delivery is quoted by state at checkout, before you pay.</p>
            </li>
            <li className={styles.featureCard}>
              <img src="/images/scene-chef.svg" alt="" aria-hidden="true" />
              <h3>Everything for your kitchen</h3>
              <p>Cookware, appliances, cabinets and fitted pieces in one store — priced in naira, no dollar surprises.</p>
            </li>
            <li className={styles.featureCard}>
              <img src="/images/scene-home.svg" alt="" aria-hidden="true" />
              <h3>More than kitchens</h3>
              <p>Bedroom, décor, fashion and electronics too — the whole home, in one checkout.</p>
            </li>
          </ul>
        </div>
      </section>

      <section className={styles.collections} aria-labelledby="collections-title">
        <div className="uk-container">
          <h2 id="collections-title">What are we hunting today?</h2>
          <p className={styles.collectionsLede}>
            Three happy shortcuts into the shop — pick one and start exploring.
          </p>
          <ul className={styles.collectionGrid}>
            <li className={styles.collectionCard}>
              <img className={styles.collectionArt} src="/images/scene-home.svg" alt="" aria-hidden="true" />
              <h3>Under ₦100,000</h3>
              <p>Lovely pieces that keep your wallet smiling.</p>
              <Link className={styles.collectionCta} href="/shop?maxPrice=100000">
                Shop the bargains →
              </Link>
            </li>
            <li className={styles.collectionCard}>
              <img className={styles.collectionArt} src="/images/scene-rider.svg" alt="" aria-hidden="true" />
              <h3>Ready to deliver</h3>
              <p>In stock right now and ready to roll to your door.</p>
              <Link className={styles.collectionCta} href="/shop?inStock=true">
                See what&apos;s ready →
              </Link>
            </li>
            <li className={styles.collectionCard}>
              <img className={styles.collectionArt} src="/images/scene-chef.svg" alt="" aria-hidden="true" />
              <h3>Customer picks</h3>
              <p>Ranked by real orders, not by us.</p>
              <Link className={styles.collectionCta} href="/shop?sort=best-selling">
                Meet the picks →
              </Link>
            </li>
          </ul>

          <nav className={styles.roomRow} aria-label="Shop by room and department">
            <span className={styles.roomLabel}>Shop by room:</span>
            <Link className={styles.roomChip} href="/c/kitchens-cabinets">Kitchens &amp; Cabinets</Link>
            <Link className={styles.roomChip} href="/c/beds-bedroom">Bedroom</Link>
            <Link className={styles.roomChip} href="/c/room-decorations">Décor</Link>
            <Link className={styles.roomChip} href="/c/womens-fashion">Women&apos;s fashion</Link>
            <Link className={styles.roomChip} href="/c/home-electronics">Electronics</Link>
          </nav>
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
          <RecentlyViewed />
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
            <img className={styles.promoArt} src="/images/scene-promo.svg" alt="" aria-hidden="true" />
          </div>
        </div>
      </section>

      <section className={styles.appPromo}>
        <div className="uk-container">
          <div className={styles.appCard}>
            <img className={styles.appArt} src="/images/scene-app.svg" alt="" aria-hidden="true" />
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
              <img src="/images/scene-sell.svg" alt="" aria-hidden="true" />
              <h3>Start selling</h3>
              <p>Make or sell kitchen and home pieces? Talk to us about reaching customers on Unique Kitchen.</p>
              <Link href="/contact">Talk to us →</Link>
            </li>
            <li className={styles.joinCard}>
              <img src="/images/scene-rider.svg" alt="" aria-hidden="true" />
              <h3>Deliver with us</h3>
              <p>Ride or run deliveries in your city? Get in touch and let’s talk about working together.</p>
              <Link href="/contact">Get in touch →</Link>
            </li>
            <li className={styles.joinCard}>
              <img src="/images/scene-track.svg" alt="" aria-hidden="true" />
              <h3>Track your order</h3>
              <p>Already ordered? Follow your delivery with the order number on your receipt.</p>
              <Link href="/track">Track it →</Link>
            </li>
          </ul>
        </div>
      </section>

      <section className={styles.mapSection} aria-labelledby="kano-map-title">
        <div className="uk-container">
          <h2 id="kano-map-title">We deliver across Kano</h2>
          <Link href="/shop" className={styles.mapCard}>
            <img src="/images/kano-map.svg" alt="Map of Kano showing delivery areas: Sabon Gari, Fagge, Nassarawa, Tarauni, Gwale, Dala, Hotoro, Bompai, Sharada, Kumbotso and Kurmi Market" />
            <span className={styles.mapCaption}>
              <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22 C5 14 2 10 2 6.5 A10 10 0 1 1 22 6.5 C22 10 19 14 12 22Z" fill="#00AD5E"/><circle cx="12" cy="7" r="3.6" fill="#fff"/></svg>
              <span>Tap your area to start shopping — we deliver to homes and businesses all across Kano and other states.</span>
            </span>
          </Link>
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
