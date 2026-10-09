'use client';

import { useEffect, useSyncExternalStore } from 'react';

const KEY = 'uk-personalization-v1';

type Memory = {
  category?: string;
  categoryName?: string;
  product?: string;
  productName?: string;
  seenAt?: number;
};

let cachedMemory: Memory | null = null;
let memoryWasRead = false;
const memoryListeners = new Set<() => void>();

function notifyMemoryListeners(): void {
  for (const listener of memoryListeners) listener();
}

function readMemorySnapshot(): Memory | null {
  if (typeof window === 'undefined') return null;
  if (!memoryWasRead) {
    memoryWasRead = true;
    try {
      const raw = window.localStorage.getItem(KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      cachedMemory =
        parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as Memory)
          : null;
    } catch {
      cachedMemory = null;
    }
  }
  return cachedMemory;
}

function subscribeToMemory(listener: () => void): () => void {
  memoryListeners.add(listener);
  if (typeof window !== 'undefined') window.addEventListener('storage', handleStorageChange);
  return () => {
    memoryListeners.delete(listener);
    if (typeof window !== 'undefined' && memoryListeners.size === 0) {
      window.removeEventListener('storage', handleStorageChange);
    }
  };
}

function handleStorageChange(event: StorageEvent): void {
  if (event.key !== KEY && event.key !== null) return;
  memoryWasRead = false;
  notifyMemoryListeners();
}

function saveMemory(next: Memory): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
    cachedMemory = next;
    memoryWasRead = true;
    notifyMemoryListeners();
  } catch {
    // Best effort only; storage may be disabled by the user's browser policy.
  }
}

export function PersonalizationCue() {
  const memory = useSyncExternalStore(subscribeToMemory, readMemorySnapshot, () => null);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const anchor = (event.target as HTMLElement).closest<HTMLAnchorElement>('a[href]');
      if (!anchor) return;
      const path = new URL(anchor.href, window.location.origin).pathname;
      const match = path.match(/^\/c\/([^/]+)/);
      if (!match) return;
      const name = anchor.textContent?.trim();
      if (!name) return;
      saveMemory({ category: match[1], categoryName: name, seenAt: Date.now() });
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
