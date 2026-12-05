import { TapBarNav } from './TapBarNav';

/**
 * The phone-only bottom navigation.
 *
 * A thin wrapper so the layout names what it means; the interactive part
 * — knowing which tab is current — is the small client component it
 * renders. It used to fetch the cart count server-side for the Cart tab's
 * badge; the Cart tab left the bar in the owner's 2026-12-05 four-tab set
 * (Home, Orders, Wallet, Profile), so there is nothing left to fetch.
 */
export function MobileTapBar() {
  return <TapBarNav />;
}
