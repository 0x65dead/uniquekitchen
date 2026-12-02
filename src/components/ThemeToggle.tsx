'use client';

import { useSyncExternalStore } from 'react';
import styles from './SiteHeader.module.css';

const STORAGE_KEY = 'uk-theme';
type Theme = 'light' | 'dark';

function systemTheme(): Theme {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

/**
 * The theme is external state: it lives on `<html data-theme>` (set by the
 * head bootstrap before paint, or by `applyTheme`) with `localStorage` as
 * its persistence, so this component subscribes to it with
 * `useSyncExternalStore` instead of mirroring it into `useState` from an
 * effect. Same-tab writes go through `setTheme` below, which notifies the
 * listeners; the `storage` event covers writes from other tabs.
 */
const listeners = new Set<() => void>();

function subscribeTheme(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  window.addEventListener('storage', onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
    window.removeEventListener('storage', onStoreChange);
  };
}

function themeSnapshot(): Theme {
  const bootstrapped = document.documentElement.dataset.theme;
  if (bootstrapped === 'light' || bootstrapped === 'dark') return bootstrapped;
  // The head bootstrap normally mirrors the saved choice into the dataset
  // before paint. If CSP blocked that inline script, recover the saved
  // choice here; CSS already paints the system preference, so this
  // fallback is the documented FOUC limitation rather than the only
  // source of a usable palette.
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') {
      // Heal the document so the snapshot stays stable and CSS agrees.
      applyTheme(stored);
      return stored;
    }
  } catch {
    // System-preference CSS remains authoritative.
  }
  return systemTheme();
}

function themeServerSnapshot(): Theme {
  // Matches what the server renders (no window, no document): the toggle's
  // first paint is the light/system default, then the client snapshot —
  // bootstrap value, saved choice, or system preference — takes over
  // after hydration, exactly as the previous effect-based recovery did.
  return 'light';
}

function setTheme(next: Theme) {
  applyTheme(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // The theme still changes for this visit when storage is unavailable.
  }
  for (const listener of listeners) listener();
}

function subscribeHydrated(): () => void {
  return () => {};
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, themeSnapshot, themeServerSnapshot);
  const hydrated = useSyncExternalStore(subscribeHydrated, () => true, () => false);

  function toggleTheme() {
    setTheme(theme === 'dark' ? 'light' : 'dark');
  }

  return (
    <button
      type="button"
      className={styles.themeToggle}
      onClick={toggleTheme}
      aria-label={hydrated ? (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode') : 'Toggle color theme'}
      aria-pressed={theme === 'dark'}
      data-testid="theme-toggle"
    >
      <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
    </button>
  );
}
