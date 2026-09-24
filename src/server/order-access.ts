/**
 * Who is allowed to look at an order.
 *
 * Three ways in, and no fourth:
 *
 *   1. the signed-in customer the order belongs to;
 *   2. staff, who can see every order;
 *   3. the browser that placed it, proved by the signed cookie described in
 *      `lib/order-grants.ts` — this is how guest checkout works.
 *
 * Knowing the order number is not one of them. Numbers are sequential by
 * design, so `UK-19092026-3` is trivially derived from `UK-19092026-2`, and
 * any check that accepted the number alone would be an enumeration hole with
 * a customer's address and phone number behind it.
 */

import { isProduction, sessionSecret } from '@/lib/config';
import { addOrderGrant, ORDER_GRANT_TTL_SECONDS, readOrderGrants } from '@/lib/order-grants';
import { cookies } from 'next/headers';

import { currentUser, isStaff } from './session';

export const ORDER_GRANT_COOKIE = 'uk_orders';

export interface OrderViewer {
  userId: string | null;
  staff: boolean;
  /** Order ids this browser has proof for. Empty for a fresh visitor. */
  grantedOrderIds: string[];
}

export async function orderViewer(): Promise<OrderViewer> {
  const [user, store] = await Promise.all([currentUser(), cookies()]);
  return {
    userId: user?.id ?? null,
    staff: isStaff(user),
    grantedOrderIds: readOrderGrants(store.get(ORDER_GRANT_COOKIE)?.value, sessionSecret()),
  };
}

export function canViewOrder(
  viewer: OrderViewer,
  order: { id: string; userId: string | null },
): boolean {
  if (viewer.staff) return true;
  if (order.userId !== null && order.userId === viewer.userId) return true;
  return viewer.grantedOrderIds.includes(order.id);
}

/**
 * Record that this browser placed an order.
 *
 * Called immediately after `createOrder`, from the checkout action — cookies
 * can only be written from an action or a route handler. Signed-in customers
 * get the grant too: it costs one cookie entry and it means the order is
 * still reachable if the session expires before they finish paying, which is
 * exactly when being locked out would be most expensive.
 */
export async function grantOrderAccess(orderId: string): Promise<void> {
  const store = await cookies();
  const next = addOrderGrant(store.get(ORDER_GRANT_COOKIE)?.value, orderId, sessionSecret());

  store.set(ORDER_GRANT_COOKIE, next, {
    httpOnly: true,
    // A plain-HTTP dev server would silently drop a Secure cookie, and the
    // customer would be locked out of the order they just placed.
    secure: isProduction(),
    sameSite: 'lax',
    path: '/',
    expires: new Date(Date.now() + ORDER_GRANT_TTL_SECONDS * 1000),
  });
}
