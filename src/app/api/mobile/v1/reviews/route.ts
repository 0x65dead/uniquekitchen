import { reviewSchema } from '@/lib/validation';
import { createProductReview } from '@/server/reviews';
import { currentUser } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Write a review.
 *
 * `createProductReview` refuses unless the caller has a DELIVERED order
 * containing that product, and files the row as `PENDING` for moderation. So
 * the app's honest confirmation is "submitted for moderation", not "posted" —
 * and the review will not appear on the PDP until a human approves it, which
 * is why `GET /products/{slug}` can legitimately return an empty list for a
 * product somebody has just reviewed.
 *
 * `verifiedPurchase` is not in the request. The server decides it from the
 * order it found.
 */
export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to write a review.');

  const parsed = await readJson(request, reviewSchema);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors), parsed.errors);
  }

  const result = await createProductReview({
    productId: parsed.data.productId,
    rating: parsed.data.rating,
    title: parsed.data.title ?? '',
    body: parsed.data.body ?? '',
  });

  if (!result.ok) return apiError('CONFLICT', result.message);
  return apiOk({ message: result.message, moderated: true });
}
