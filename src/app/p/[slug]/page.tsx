import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { AddToCartForm } from '@/components/AddToCartForm';
import { addWishlistAndReturn } from '@/app/_actions/wishlist';
import { Breadcrumbs, type Crumb } from '@/components/Breadcrumbs';
import { Price } from '@/components/Price';
import { ProductGallery } from '@/components/ProductGallery';
import { ProductRail } from '@/components/ProductRail';
import { ProductViewTracker } from '@/components/ProductViewTracker';
import { RecentlyViewed } from '@/components/RecentlyViewed';
import { ReviewForm } from '@/components/ReviewForm';
import { findCategory } from '@/lib/taxonomy';
import { brandConfig } from '@/lib/config';
import { relatedProducts, type ProductSummary } from '@/server/catalogue';
import {
  listProductDeliveryRules,
  type ProductDeliveryRule,
} from '@/server/product-delivery';
import { productReviews } from '@/server/reviews';
import { currentUser } from '@/server/session';
import { readCatalogue } from '@/server/health';

import { loadProduct } from './product';
import styles from './page.module.css';
import type { ProductReviewRow } from '@/server/reviews';

export const dynamic = 'force-dynamic';

const NO_RELATED: ProductSummary[] = [];

interface PageProps {
  params: Promise<{ slug: string }>;
}

/**
 * The product, read once per request.
 *
 * Now defined in `layout.tsx`, because the layout has to resolve existence
 * before this page is allowed to stream — see the note there. `cache()` means
 * the layout, `generateMetadata` and the body below are still one query.
 */
const load = loadProduct;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await load(slug);
  // Belt and braces. `layout.tsx` is what actually keeps the status at 404 once
  // this segment has a `loading.tsx` — see the note there — but refusing here
  // too costs nothing (`loadProduct` is cached) and means metadata is never
  // generated for a product that is not for sale.
  if (!product) notFound();

  return {
    title: product.seoTitle ?? product.name,
    description:
      product.seoDescription ??
      product.description?.slice(0, 160) ??
      `${product.name} — available from Unique Kitchen, delivered across Nigeria.`,
    openGraph: { title: product.name, type: 'website' },
  };
}

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await load(slug);
  if (!product) notFound();

  const [related, reviews, user, deliveryRules] = await Promise.all([
    readCatalogue(NO_RELATED, () => relatedProducts(product.id, product.categoryId, product.tags, 8)),
    readCatalogue<ProductReviewRow[]>([], () => productReviews(product.id)),
    currentUser(),
    readCatalogue<ProductDeliveryRule[]>([], () => listProductDeliveryRules(product.id)),
  ]);

  const trail: Crumb[] = [
    { label: 'Shop', href: '/shop' },
    ...product.categoryPathSlugs.map((pathSlug) => ({
      label: findCategory(pathSlug)?.name ?? pathSlug,
      href: `/c/${pathSlug}`,
    })),
    { label: product.name, href: `/p/${product.slug}` },
  ];

  const specs = Object.entries(product.specifications).filter(([, value]) => value != null);
  const dimensions = Object.entries(product.dimensions ?? {}).filter(([, value]) => value != null);
  const brand = brandConfig();
  const whatsappHref = whatsappLink(brand.supportPhone, product.name, product.slug);

  return (
    <div className={`uk-container ${styles.page}`}>
      <ProductViewTracker
        productId={product.id}
        productName={product.name}
        category={product.categorySlug}
        categoryName={product.categoryName}
        slug={product.slug}
        priceKobo={product.priceKobo}
        imageCid={product.primaryImageCid}
      />

      <div className={styles.breadcrumbRow}>
        <Breadcrumbs trail={trail} />
      </div>

      <div className={styles.layout}>
        <ProductGallery
          images={product.images}
          productName={product.name}
          fallbackCid={product.primaryImageCid}
        />

        <div className={styles.buyBox}>
          <p className={styles.category}>
            <Link href={`/c/${product.categorySlug}`}>{product.categoryName}</Link>
          </p>

          <h1 className={styles.title}>{product.name}</h1>

          <div className={styles.meta}>
            {product.ratingCount > 0 ? (
              <p className={styles.rating}>
                <span aria-hidden="true">★</span> {product.ratingAvg.toFixed(1)}
                <span className={styles.ratingCount}>
                  {' '}
                  ({product.ratingCount} {product.ratingCount === 1 ? 'review' : 'reviews'})
                </span>
              </p>
            ) : null}
            <p className={styles.sku}>
              SKU <span>{product.sku}</span>
            </p>
          </div>

          {product.requiresQuote ? (
            <QuoteBox name={product.name} />
          ) : (
            <>
              <Price
                kobo={product.priceKobo}
                compareAtKobo={product.compareAtKobo}
                discountPercent={product.discountPercent}
                size="lg"
              />

              <Availability
                inStock={product.inStock}
                lowStock={product.lowStock}
                availableQuantity={product.availableQuantity}
              />

              <div className={styles.actionsRow}>
                <AddToCartForm
                  productId={product.id}
                  variants={product.variants}
                  inStock={product.inStock}
                  availableQuantity={product.availableQuantity}
                />
                <form action={addWishlistAndReturn}>
                  <input type="hidden" name="productId" value={product.id} />
                  <input type="hidden" name="next" value={`/p/${product.slug}`} />
                  <button className="uk-button uk-button--secondary" type="submit">♡ Save</button>
                </form>
              </div>
              <div className={styles.purchaseTrust} aria-label="Purchase assurances">
                <span>Secure payment</span>
                <span>Pay on delivery where supported</span>
                <span>Easy returns</span>
              </div>
              {whatsappHref ? (
                <a
                  className={styles.whatsapp}
                  href={whatsappHref}
                  target="_blank"
                  rel="noreferrer"
                >
                  Ask about this item on WhatsApp <span aria-hidden="true">↗</span>
                </a>
              ) : null}
            </>
          )}

          {product.description ? (
            <div className={styles.description}>
              {product.description.split(/\n{2,}/).map((paragraph) => (
                <p key={paragraph.slice(0, 40)}>{paragraph}</p>
              ))}
            </div>
          ) : null}

          <div className={styles.accordions}>
            {specs.length ? (
              <Accordion title="Specifications" open>
                <dl className={styles.specs}>
                  {specs.map(([key, value]) => (
                    <div key={key}>
                      <dt>{humanise(key)}</dt>
                      <dd>{String(value)}</dd>
                    </div>
                  ))}
                </dl>
              </Accordion>
            ) : null}

            {dimensions.length || product.weightGrams ? (
              <Accordion title="Dimensions">
                <dl className={styles.specs}>
                  {dimensions.map(([key, value]) => (
                    <div key={key}>
                      <dt>{humanise(key)}</dt>
                      <dd>{String(value)}</dd>
                    </div>
                  ))}
                  {product.weightGrams ? (
                    <div>
                      <dt>Weight</dt>
                      <dd>{formatWeight(product.weightGrams)}</dd>
                    </div>
                  ) : null}
                </dl>
              </Accordion>
            ) : null}

            {/* Shipping and returns are merchant policy. They render only when
                the product record carries them — an invented delivery promise
                on a commerce page is a promise the business has to keep. */}
            {product.shippingInfo || deliveryRules.length ? (
              <Accordion title="Delivery">
                {product.shippingInfo ? <p>{product.shippingInfo}</p> : null}
                {deliveryRules.length ? (
                  <>
                    <dl className={styles.specs}>
                      {deliveryRules.map((rule) => (
                        <div key={rule.state}>
                          <dt>{rule.state}</dt>
                          <dd>About {formatDeliveryWindow(rule.minMinutes, rule.maxMinutes)}</dd>
                        </div>
                      ))}
                    </dl>
                    <p>
                      Delivery is not charged online — the delivery partner confirms
                      the fee with you before dispatch.
                    </p>
                  </>
                ) : null}
              </Accordion>
            ) : null}

            {product.returnInfo ? (
              <Accordion title="Returns">
                <p>{product.returnInfo}</p>
              </Accordion>
            ) : null}
          </div>
        </div>
      </div>

      <section className={styles.reviews} aria-labelledby="reviews-title">
        <h2 id="reviews-title">Customer reviews</h2>
        {reviews.length ? <div className={styles.reviewList}>{reviews.map((review)=><article key={review.id} className="uk-card" style={{padding:'1rem'}}><strong>{'★'.repeat(review.rating)}{'☆'.repeat(5-review.rating)}</strong><h3>{review.title||'Review'}</h3><p>{review.body}</p><small>{review.full_name.split(/\s+/)[0]}{review.verified_purchase?' · Verified purchase':''}</small></article>)}</div> : <p>No approved reviews yet.</p>}
        {user ? <div style={{marginTop:'1.5rem'}}><h3>Have you received this item?</h3><p>Verified buyers can submit a review after delivery.</p><ReviewForm productId={product.id}/></div> : <p><Link href={`/signin?next=${encodeURIComponent(`/p/${product.slug}`)}`}>Sign in</Link> to leave a review after delivery.</p>}
      </section>

      <RecentlyViewed excludeSlug={product.slug} />

      {related.length ? (
        <div className={styles.related}>
          <ProductRail title="You may also like" products={related} />
        </div>
      ) : null}
    </div>
  );
}

function Accordion({
  title,
  open = false,
  children,
}: {
  title: string;
  open?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className={styles.accordion} open={open}>
      <summary>{title}</summary>
      <div className={styles.accordionBody}>{children}</div>
    </details>
  );
}

function Availability({
  inStock,
  lowStock,
  availableQuantity,
}: {
  inStock: boolean;
  lowStock: boolean;
  availableQuantity: number | null;
}) {
  if (!inStock) {
    return (
      <p className={styles.stock} data-tone="out">
        Out of stock
      </p>
    );
  }

  if (lowStock && availableQuantity !== null) {
    return (
      <p className={styles.stock} data-tone="low">
        Only {availableQuantity} left
      </p>
    );
  }

  return (
    <p className={styles.stock} data-tone="in">
      In stock
    </p>
  );
}

/**
 * Made-to-measure items have no shelf price, so the page asks for a brief
 * instead of showing a figure. A fitted kitchen priced before anyone has
 * measured the room would be a number we could not honour.
 */
function QuoteBox({ name }: { name: string }) {
  return (
    <div className={styles.quote}>
      <p className={styles.quoteTitle}>Priced after measuring</p>
      <p className={styles.quoteBody}>
        {name} is built to your room. Send us the space and we will come back with a design and a
        firm quote.
      </p>
      <Link className="uk-button" href="/shop">
        Browse the catalogue
      </Link>
    </div>
  );
}

/** `doorFinish` / `door_finish` → `Door finish`. */
function whatsappLink(phone: string | null, productName: string, slug: string): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (!digits) return null;
  const international = digits.startsWith('0') ? '234' + digits.slice(1) : digits;
  const message = `Hi Unique Kitchen, I'm interested in "${productName}" (${slug}). Is it available?`;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
}

function humanise(key: string): string {
  const spaced = key.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1).toLowerCase();
}

/**
 * A delivery window in the units people actually talk in. Minutes are the
 * stored unit in `product_delivery_options`; under an hour stays minutes,
 * under a day becomes hours, and anything longer is days.
 */
function formatDeliveryWindow(minMinutes: number, maxMinutes: number): string {
  const format = (minutes: number): string => {
    if (minutes < 60) return `${minutes} mins`;
    if (minutes < 60 * 24) {
      const hours = minutes / 60;
      return `${Number.isInteger(hours) ? hours : hours.toFixed(1)} hrs`;
    }
    const days = minutes / (60 * 24);
    return `${Number.isInteger(days) ? days : days.toFixed(1)} days`;
  };
  return minMinutes === maxMinutes
    ? format(minMinutes)
    : `${format(minMinutes)} – ${format(maxMinutes)}`;
}

function formatWeight(grams: number): string {
  return grams >= 1000 ? `${(grams / 1000).toFixed(grams % 1000 === 0 ? 0 : 1)} kg` : `${grams} g`;
}
