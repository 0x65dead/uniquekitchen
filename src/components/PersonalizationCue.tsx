'use client';

import { useEffect, useState } from 'react';

const KEY = 'uk-personalization-v1';

type Memory = {
  category?: string;
  categoryName?: string;
  product?: string;
  productName?: string;
  seenAt?: number;
};

export function PersonalizationCue() {
  const [memory, setMemory] = useState<Memory | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(KEY);
      if (raw) setMemory(JSON.parse(raw) as Memory);
    } catch {
      // Personalization is an enhancement; never let storage policy block the page.
    }

    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
      if (!anchor) return;
      const path = new URL(anchor.href, window.location.origin).pathname;
      const match = path.match(/^\/c\/([^/]+)/);
      if (!match) return;
      const name = anchor.textContent?.trim();
      if (!name) return;
      const next: Memory = { category: match[1], categoryName: name, seenAt: Date.now() };
      try {
        window.localStorage.setItem(KEY, JSON.stringify(next));
        setMemory(next);
      } catch {
        // Best effort only.
      }
    };

    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, []);

  if (!memory?.category || !memory.categoryName) return null;

  return (
    <a
      href={`/c/${memory.category}`}
      aria-label={`Continue exploring ${memory.categoryName}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.5rem',
        minHeight: '44px',
        padding: '0.55rem 0.9rem',
        marginTop: '1rem',
        border: '1px solid rgb(240 217 180 / .28)',
        borderRadius: '999px',
        background: 'rgb(250 247 242 / .08)',
        color: 'var(--uk-on-dark)',
        fontSize: 'var(--uk-text-sm)',
        fontWeight: 'var(--uk-weight-semibold)',
        backdropFilter: 'blur(18px)',
      }}
    >
      <span aria-hidden="true">↗</span>
      Continue exploring {memory.categoryName}
    </a>
  );
}
