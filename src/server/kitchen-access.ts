/**
 * Who is allowed to look at a kitchen enquiry.
 *
 * Exactly the problem `order-access.ts` solves, for exactly the same reason:
 * `KQ-24092026-3` is trivially derived from `KQ-24092026-2`, so a confirmation
 * page that trusted the reference in its own URL would let anyone walk the
 * day's enquiries — and, just as usefully to a competitor, count them.
 *
 * Three ways in, and no fourth:
 *
 *   1. the signed-in customer the enquiry belongs to;
 *   2. staff;
 *   3. the browser that sent it, proved by a signed cookie.
 *
 * The signed-list codec in `lib/order-grants.ts` is generic over an opaque id —
 * its own internals call the value a `resource` — so it is reused here under a
 * separate cookie rather than copied. A second implementation of the same HMAC
 * scheme is a second thing to get wrong, and this one is already tested.
 */

import { isProduction, sessionSecret } from '@/lib/config';
import { addOrderGrant, ORDER_GRANT_TTL_SECONDS, readOrderGrants } from '@/lib/order-grants';
import { cookies } from 'next/headers';

import { currentUser, isStaff } from './session';

export const KITCHEN_GRANT_COOKIE = 'uk_kitchen';

export interface KitchenViewer {
  userId: string | null;
  staff: boolean;
  /** Enquiry ids this browser has proof for. Empty for a fresh visitor. */
  grantedIds: string[];
}

export async function kitchenViewer(): Promise<KitchenViewer> {
  const [user, store] = await Promise.all([currentUser(), cookies()]);
  return {
    userId: user?.id ?? null,
    staff: isStaff(user),
    grantedIds: readOrderGrants(store.get(KITCHEN_GRANT_COOKIE)?.value, sessionSecret()),
  };
}

export function canViewKitchenRequest(
  viewer: KitchenViewer,
  request: { id: string; userId: string | null },
): boolean {
  if (viewer.staff) return true;
  if (request.userId !== null && request.userId === viewer.userId) return true;
  return viewer.grantedIds.includes(request.id);
}

/**
 * Record that this browser sent an enquiry.
 *
 * Called from the server action straight after the insert, because a cookie
 * can only be written from an action or a route handler — never from the page
 * that later reads it.
 */
export async function grantKitchenAccess(requestId: string): Promise<void> {
  const store = await cookies();
  const next = addOrderGrant(store.get(KITCHEN_GRANT_COOKIE)?.value, requestId, sessionSecret());

  store.set(KITCHEN_GRANT_COOKIE, next, {
    httpOnly: true,
    // A plain-HTTP dev server drops a Secure cookie silently, which would lock
    // the customer out of the confirmation for the enquiry they just sent.
    secure: isProduction(),
    sameSite: 'lax',
    path: '/',
    expires: new Date(Date.now() + ORDER_GRANT_TTL_SECONDS * 1000),
  });
}
