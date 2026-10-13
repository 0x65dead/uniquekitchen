import { kitchenEnquirySchema } from '@/lib/validation';
import { createKitchenRequest } from '@/server/kitchen';
import { hitRateLimit } from '@/server/rate-limit';
import { clientContext, currentUser } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, readJson } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * The fitted-kitchen enquiry — the eight-step questionnaire.
 *
 * Kept whole in the native app because it is the thing the business does that
 * a marketplace app cannot: a measured, quoted, installed kitchen. The wizard
 * validates step by step against `.pick()`ed subsets of this same schema, so
 * the final submit cannot carry a combination the server would refuse.
 *
 * `createKitchenRequest` takes an advisory lock on the phone number and
 * returns the existing reference when the same person submits the same layout
 * twice in the duplicate window. `reused: true` means "we already have this" —
 * the app shows the original reference rather than claiming a second enquiry
 * was filed.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, kitchenEnquirySchema);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors), parsed.errors);
  }

  const context = await clientContext();
  const limit = await hitRateLimit('kitchen-enquiry-ip', context.ipAddress ?? 'unknown', {
    limit: 10,
    windowSeconds: 3600,
  });
  if (!limit.allowed) {
    return apiError('RATE_LIMITED', 'Too many enquiries from here. Please try again later.');
  }

  const user = await currentUser();
  const stored = await createKitchenRequest(parsed.data, { userId: user?.id ?? null });

  return apiOk({ reference: stored.reference, reused: stored.reused });
}
