'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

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
              >
                <span className={styles.icon}>
                  <Icon size={21} />
                  {href === '/cart' && cartCount > 0 ? (
                    <span className={styles.badge} aria-hidden="true">
                      {cartCount > 99 ? '99+' : cartCount}
                    </span>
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
