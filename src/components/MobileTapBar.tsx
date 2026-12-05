import { shellCartCount } from '@/server/storefront';

import { TapBarNav } from './TapBarNav';

/**
 * The phone-only bottom navigation.
 *
 * Server side so the cart count is correct on first paint; the interactive part
 * — knowing which tab is current — is the small client component it renders.
 */
export async function MobileTapBar() {
  const count = await shellCartCount();
  return <TapBarNav cartCount={count} />;
}
