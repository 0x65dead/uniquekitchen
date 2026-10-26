import { cache } from 'react';

import { query } from '@/lib/db';
import { currentUser } from '@/server/session';

export interface WishlistMembership {
  signedIn: boolean;
  productIds: ReadonlySet<string>;
}

/**
 * Request-scoped membership lookup for cards. The primary key on
 * wishlist_items(user_id, product_id) supports this user-scoped read directly.
 * Database/session failures fail open: cards render an unfilled heart.
 */
export const getWishlistMembership = cache(async (): Promise<WishlistMembership> => {
  let signedIn = false;
  try {
    const user = await currentUser();
    if (!user) return { signedIn: false, productIds: new Set<string>() };

    signedIn = true;
    const rows = await query<{ product_id: string }>(
      'SELECT product_id FROM wishlist_items WHERE user_id = $1',
      [user.id],
    );
    return { signedIn: true, productIds: new Set(rows.map((row) => row.product_id)) };
  } catch (error) {
    console.error(
      '[wishlist] membership read failed',
      error instanceof Error ? error.message : 'unknown error',
    );
    return { signedIn, productIds: new Set<string>() };
  }
});
