'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { BagIcon, HomeIcon, UserIcon, WalletIcon } from './icons';
import styles from './TapBarNav.module.css';

/**
 * The four tabs, matching the Android app's bottom bar (owner's set,
 * 2026-12-05): Home, Orders, Wallet, Profile. Shop and Cart are not
 * tabs — the shop is reached through the header, the categories and
 * search, and the cart through the header's cart button, as in the app.
 */
const TABS = [
  { href: '/', label: 'Home', Icon: HomeIcon },
  { href: '/account/orders', label: 'Orders', Icon: BagIcon },
  { href: '/account/wallet', label: 'Wallet', Icon: WalletIcon },
  { href: '/account', label: 'Profile', Icon: UserIcon },
] as const;

function isCurrent(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/';
  if (href === '/account') {
    // Orders and the wallet sit under /account but have their own tabs:
    // Profile is current for the account section except on those pages,
    // or two tabs would light up at once there.
    return (
      (pathname === href || pathname.startsWith(`${href}/`)) &&
      !pathname.startsWith('/account/wallet') &&
      !pathname.startsWith('/account/orders')
    );
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function TapBarNav() {
  const pathname = usePathname();

  /**
   * Tapping the tab you are already on returns you to the top of it.
   *
   * Every mobile application does this and the convention is strong enough that
   * people reach for it without thinking. Navigating to the page you are
   * already on is the alternative, which costs a round trip to arrive exactly
   * where you started.
   *
   * `preventDefault` only when the tab really is current, so every other tap
   * stays an ordinary link — prefetched, middle-clickable, and working with no
   * JavaScript at all.
   */
  const onTabClick = (event: React.MouseEvent<HTMLAnchorElement>, current: boolean) => {
    if (!current) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <nav className={styles.bar} aria-label="Primary">
      <ul>
        {TABS.map(({ href, label, Icon }) => {
          const current = isCurrent(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                className={styles.tab}
                data-current={current || undefined}
                aria-current={current ? 'page' : undefined}
                onClick={(event) => onTabClick(event, current)}
              >
                <span className={styles.icon}>
                  <Icon size={21} />
                </span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
