import { cartItemCount } from '@/server/cart';
import { readCatalogue } from '@/server/health';
import { cartOwner, currentUser } from '@/server/session';
import { apiOk, serialiseUser } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Who the app is, and what its cart badge should read.
 *
 * `user: null` is a normal answer, not an error — browsing and a guest cart
 * both work signed out, so a 401 here would be wrong. The app calls this on
 * resume to re-sync a session that may have expired while it was backgrounded.
 *
 * The badge count comes with it because the two are always wanted together and
 * because the badge must never be a number the app remembered: a session that
 * expired has a different cart.
 */
export async function GET() {
  const [user, owner] = await Promise.all([currentUser(), cartOwner()]);
  const itemCount = await readCatalogue(0, () => cartItemCount(owner));

  return apiOk({
    user: user ? serialiseUser(user) : null,
    cartItemCount: itemCount,
  });
}
