import { getProductBySlug, relatedProducts } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';
import { productReviews } from '@/server/reviews';
import { listProductDeliveryRules } from '@/server/product-delivery';
import {
  apiError,
  apiOk,
  serialiseProductDetail,
  serialiseProductSummary,
} from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * A product page, with everything below the fold included.
 *
 * Reviews, related items and the states this product has its own delivery rule
 * for all arrive with the product. The PDP is one screen the customer scrolls,
 * and four lazy requests behind four spinners is how a native page ends up
 * feeling slower than the website it replaced.
 *
 * `reviews` carries only approved rows — `productReviews` applies that filter —
 * and an empty array is a legitimate answer the app renders as "No approved
 * reviews yet". Nothing here invents a rating or a review count.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!slug || slug.length > 200) return apiError('NOT_FOUND', 'That product could not be found.');

  const product = await readCatalogue(null, () => getProductBySlug(slug));
  if (product === null) return apiError('NOT_FOUND', 'That product could not be found.');

  const [reviews, related, deliveryRules] = await Promise.all([
    readCatalogue([], () => productReviews(product.id)),
    readCatalogue([], () => relatedProducts(product.id, product.categoryId, product.tags, 8)),
    readCatalogue([], () => listProductDeliveryRules(product.id)),
  ]);

  return apiOk(
    {
      product: serialiseProductDetail(product),
      reviews: reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        title: review.title,
        body: review.body,
        verifiedPurchase: review.verified_purchase,
        authorName: review.full_name,
        createdAt: new Date(review.created_at).toISOString(),
      })),
      related: related.map(serialiseProductSummary),
      /**
       * The states this product has its own delivery rule for. The app seeds
       * its state picker with these; any other state falls through to the zone
       * system, which `GET /products/{slug}/delivery` resolves.
       */
      deliveryStates: deliveryRules.map((rule) => rule.state),
    },
    'private, max-age=30, stale-while-revalidate=120',
  );
}
