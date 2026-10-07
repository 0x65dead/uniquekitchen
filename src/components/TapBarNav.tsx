'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { CartBadge } from './CartBadge';
import { CartIcon, GridIcon, HomeIcon, RulerIcon, UserIcon } from './icons';
import styles from './TapBarNav.module.css';

const TABS = [
  { href: '/', label: 'Home', Icon: HomeIcon },
  { href: '/shop', label: 'Shop', Icon: GridIcon },
  { href: '/kitchen-design', label: 'Design', Icon: RulerIcon },
  { href: '/cart', label: 'Cart', Icon: CartIcon },
  { href: '/account', label: 'Account', Icon: UserIcon },
] as const;

function isCurrent(pathname: string, href: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

export function TapBarNav({ cartCount }: { cartCount: number }) {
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
                  {href === '/cart' ? (
                    <CartBadge serverCount={cartCount} className={styles.badge} />
                  ) : null}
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
