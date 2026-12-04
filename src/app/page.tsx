import Link from 'next/link';

import { ProductGrid } from '@/components/ProductGrid';
import { RecentlyViewed } from '@/components/RecentlyViewed';
import { RecommendedGrid } from '@/components/RecommendedGrid';
import { SiteFooter } from '@/components/SiteFooter';
import {
  listBestSellers,
  listFreeDeliveryPicks,
  listRecommendedProducts,
  type ProductSummary,
} from '@/server/catalogue';
import { brandConfig } from '@/lib/config';
import { publicImageUrl } from '@/lib/media';
import { readCatalogue } from '@/server/health';
import { recentApprovedReviews, type RecentReviewRow } from '@/server/reviews';

import styles from './marketplace-page.module.css';

export const dynamic = 'force-dynamic';

const NO_PRODUCTS: ProductSummary[] = [];
const NO_RECOMMENDATIONS = { items: NO_PRODUCTS, total: 0, page: 1, perPage: 20, pageCount: 1 };
const NO_REVIEWS: RecentReviewRow[] = [];

export default async function HomePage() {
  const [bestSellers, freeDeliveryPicks, recommendations, reviews] = await Promise.all([
    readCatalogue(NO_PRODUCTS, () => listBestSellers(12)),
    readCatalogue(NO_PRODUCTS, () => listFreeDeliveryPicks(12)),
    readCatalogue(NO_RECOMMENDATIONS, () => listRecommendedProducts(1, 20)),
    readCatalogue(NO_REVIEWS, () => recentApprovedReviews(3)),
  ]);
  const brand = brandConfig();
  const waDigits = (brand.supportPhone ?? '').replace(/\D/g, '');
  const waIntl = waDigits.startsWith('0') ? `234${waDigits.slice(1)}` : waDigits;
  const quoteHref = waIntl
    ? `https://wa.me/${waIntl}?text=${encodeURIComponent('Hi Unique Kitchen, I want something made to measure for my room.')}`
    : '/contact';
  const cardImages = [0, 1, 2].map((i) => {
    const product = bestSellers[i];
    return product
      ? publicImageUrl(product.primaryImageCid, { width: 640, format: 'auto', fit: 'cover' })
      : null;
  });

  return (
    <>
      <section className={styles.marketplaceLead}>
        <div className="uk-container">
          <div className={styles.leadRow}>
            <div>
              <p className={styles.leadEyebrow}>Barka da zuwa — welcome to Unique Kitchen</p>
              <h1>You need a <em>new kitchen?</em></h1>
              <p>Cookware, appliances, dining and everything for a kitchen that works — priced in naira, from our store in Kano and delivered across Nigeria. Plus bedroom, décor and everyday essentials.</p>
              <Link href="/shop" className={styles.leadCta}>Start shopping →</Link>
              <div className={styles.leadChips}>
                <Link className={styles.leadChip} href="/c/cookware">Shop cookware</Link>
                <Link className={styles.leadChip} href="/c/tableware">Dining &amp; tableware</Link>
                <Link className={styles.leadChip} href="/c/kitchens-cabinets">Kitchens &amp; cabinets</Link>
              </div>
            </div>
          </div>
          <img className={`${styles.heroSpot} ${styles.spotA}`} src="/images/float-pot.svg" alt="" aria-hidden="true" />
          <img className={`${styles.heroSpot} ${styles.spotB}`} src="/images/float-pan.svg" alt="" aria-hidden="true" />
          <img className={`${styles.heroSpot} ${styles.spotC}`} src="/images/float-whisk.svg" alt="" aria-hidden="true" />
          <img className={`${styles.heroSpot} ${styles.spotD}`} src="/images/float-star.svg" alt="" aria-hidden="true" />
          <img className={styles.heroArt} src="/images/scene-hero.svg" alt="" aria-hidden="true" />
        </div>
      </section>

      {bestSellers.length ? (
        <section className={styles.picksLead}>
          <div className="uk-container">
            <ProductGrid title="Customer picks" products={bestSellers} href="/shop?sort=best-selling" hrefLabel="View best sellers" />
          </div>
        </section>
      ) : null}

      {freeDeliveryPicks.length ? (
        <section className={styles.picksLead}>
          <div className="uk-container">
            <ProductGrid title="Free-delivery picks" products={freeDeliveryPicks} href="/shop?tags=free-delivery" hrefLabel="View free-delivery picks" />
          </div>
        </section>
      ) : null}

      <section className={styles.collections} aria-labelledby="collections-title">
        <div className="uk-container">
          <h2 id="collections-title">Collections</h2>
          <p className={styles.collectionsLede}>
            Three happy shortcuts into the shop — pick one and start exploring.
          </p>
          <ul className={styles.collectionGrid}>
            <li className={styles.collectionCard}>
              {cardImages[0] ? (<img className={styles.collectionPhoto} src={cardImages[0]} alt="" loading="lazy" />) : (<img className={styles.collectionArt} src="/images/scene-sell.svg" alt="" aria-hidden="true" />)}
              <h3>Under ₦100,000</h3>
              <p>Affordable deals for your kitchen.</p>
              <Link className={styles.collectionCta} href="/shop?maxPrice=100000">
                Shop the bargains →
              </Link>
            </li>
            <li className={styles.collectionCard}>
              {cardImages[1] ? (<img className={styles.collectionPhoto} src={cardImages[1]} alt="" loading="lazy" />) : (<img className={styles.collectionArt} src="/images/scene-track.svg" alt="" aria-hidden="true" />)}
              <h3>Ready to deliver</h3>
              <p>In stock right now and ready to roll to your door.</p>
              <Link className={styles.collectionCta} href="/shop?inStock=true">
                See what&apos;s ready →
              </Link>
            </li>
            <li className={styles.collectionCard}>
              {cardImages[2] ? (<img className={styles.collectionPhoto} src={cardImages[2]} alt="" loading="lazy" />) : (<img className={styles.collectionArt} src="/images/scene-app.svg" alt="" aria-hidden="true" />)}
              <h3>Customer picks</h3>
              <p>Most loved by buyers.</p>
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
          <RecentlyViewed />
        </div>
      </section>

      <section className={styles.features}>
        <div className="uk-container">
          <ul className={styles.featureGrid}>
            <li className={styles.featureCard}>
              <img src="/images/scene-rider.svg" alt="" aria-hidden="true" />
              <h3>Fast delivery</h3>
              <p>Order from anywhere in Nigeria and get it to your door — our delivery partner confirms the delivery fee with you after you order, before anything is dispatched.</p>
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

      <section className={styles.catalogueSections}>
        <div className="uk-container">
          {recommendations.items.length ? (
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

      <section className={styles.custom} aria-labelledby="custom-title">
        <div className="uk-container">
          <h2 id="custom-title">Made to measure, built for your room</h2>
          <p className={styles.customLede}>
            Fitted kitchens, cabinets and wardrobes are not shelf items — here is how a custom piece
            goes from your room to your home.
          </p>
          <ol className={styles.customGrid}>
            <li className={styles.customStep}>
              <span className={styles.customNum}>1</span>
              <h3>Share your room</h3>
              <p>Send us photos of the space and rough sizes on WhatsApp — that is enough to start.</p>
            </li>
            <li className={styles.customStep}>
              <span className={styles.customNum}>2</span>
              <h3>We measure and quote</h3>
              <p>We confirm the measurements and give you one clear price in naira before any work begins.</p>
            </li>
            <li className={styles.customStep}>
              <span className={styles.customNum}>3</span>
              <h3>We build and deliver</h3>
              <p>Your piece is built, delivered and fitted — and you follow it the whole way.</p>
            </li>
          </ol>
          <a className={styles.customCta} href={quoteHref} target={quoteHref.startsWith('http') ? '_blank' : undefined} rel="noreferrer">
            Get a quote on WhatsApp
          </a>
        </div>
      </section>

      {reviews.length ? (
        <section className={styles.reviews} aria-labelledby="reviews-title">
          <div className="uk-container">
            <h2 id="reviews-title">What customers say</h2>
            <ul className={styles.reviewGrid}>
              {reviews.map((review) => (
                <li key={review.id} className={styles.reviewCard}>
                  <span className={styles.reviewStars} aria-label={`Rated ${review.rating} out of 5`}>
                    {'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}
                  </span>
                  {review.title ? <strong>{review.title}</strong> : null}
                  {review.body ? <p>{review.body}</p> : null}
                  <small>
                    {review.full_name}
                    {review.verified_purchase ? ' · Verified purchase' : ''} · on{' '}
                    <Link href={`/p/${review.product_slug}`}>{review.product_name}</Link>
                  </small>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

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

      <SiteFooter />
    </>
  );
}
