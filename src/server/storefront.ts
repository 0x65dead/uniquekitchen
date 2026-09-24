/**
 * Request-scoped reads for the site shell.
 *
 * The header and the mobile tap bar both want the cart count, and both want to
 * know whether anyone is signed in. Without memoisation that is four queries on
 * every page view for two facts. `cache()` from React deduplicates per request,
 * so each fact is fetched once no matter how many components ask.
 *
 * Every read here is wrapped in `readCatalogue`, because the shell renders on
 * every route including the setup screens — a header that throws would take the
 * "your database is not configured" page down with it.
 */

import { cache } from 'react';

import { cartItemCount } from './cart';
import { readCatalogue } from './health';
import { cartOwner, currentUser, type SessionUser } from './session';

export const shellCartCount = cache(async (): Promise<number> =>
  readCatalogue(0, async () => cartItemCount(await cartOwner())),
);

export const shellUser = cache(async (): Promise<SessionUser | null> =>
  readCatalogue<SessionUser | null>(null, () => currentUser()),
);
