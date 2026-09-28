/**
 * The signed-in account area.
 *
 * ── Why this file exists ──────────────────────────────────────────────────
 *
 * Every page under `account/` calls `requireUser()`, and `requireUser()`
 * throws a 401 `AuthorizationError` at a visitor who is not signed in. With
 * no layout to catch it that throw reached `app/error.tsx`, so the honest
 * answer — "you need to sign in" — was served as a 500 on all four pages.
 * Catching it here fixes them together, the way `admin/layout.tsx` covers the
 * order desk: a layout renders around its children, so a guard placed here
 * cannot be forgotten by a page added under it later.
 *
 * ── It differs from the admin guard in exactly one way ────────────────────
 *
 * `requireStaff()` has two failure modes and answers them differently — no
 * session is sent to sign in, while a signed-in customer gets a 404 so the
 * existence of the staff surface is never confirmed. `requireUser()` has only
 * the first: any signed-in user may read their own account. So there is no
 * 404 branch to write here, and inventing one would be unreachable code.
 *
 * A layout is given neither the pathname nor the search params, so `next`
 * cannot name the particular page that was asked for. `/account` is the
 * landing spot, as `/admin/orders` is for the desk.
 */

import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { isDatabaseConfigured } from '@/server/health';
import { AuthorizationError, requireUser } from '@/server/session';

export const metadata: Metadata = {
  // Nothing here is meaningful to a crawler: every page is behind the guard
  // above and would answer a redirect to /signin anyway.
  robots: { index: false, follow: false },
};

/** Reads a session cookie. Never cached, never prerendered. */
export const dynamic = 'force-dynamic';

export default async function AccountLayout({ children }: { children: ReactNode }) {
  // Without a database there is no session to read, and `requireUser()` would
  // fail as a connection error rather than an authorization one. The sign-in
  // page makes the same check before it looks for a user.
  if (!isDatabaseConfigured()) notFound();

  try {
    await requireUser();
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) {
      redirect('/signin?next=%2Faccount');
    }
    throw error;
  }

  return <>{children}</>;
}
