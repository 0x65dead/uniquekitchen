'use client';

import { useEffect, useState } from 'react';
import styles from './SiteHeader.module.css';

const STORAGE_KEY = 'uk-theme';
type Theme = 'light' | 'dark';

function systemTheme(): Theme {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

function initialTheme(): Theme {
  if (typeof document !== 'undefined') {
    const bootstrapped = document.documentElement.dataset.theme;
    if (bootstrapped === 'light' || bootstrapped === 'dark') return bootstrapped;
  }
  return systemTheme();
}

function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
}

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    // The head bootstrap normally sets this before paint. If CSP blocks that
    // inline script, recover the saved choice after hydration; CSS already
    // paints the system preference, so this fallback is the documented FOUC
    // limitation rather than the only source of a usable palette.
    const bootstrapped = document.documentElement.dataset.theme;
    if (bootstrapped !== 'light' && bootstrapped !== 'dark') {
      try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored === 'light' || stored === 'dark') {
          applyTheme(stored);
          setTheme(stored);
        }
      } catch {
        // System-preference CSS and initialTheme remain authoritative.
      }
    }
    setHydrated(true);
  }, []);

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    applyTheme(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The theme still changes for this visit when storage is unavailable.
    }
  }

  return (
    <button
      type="button"
      className={styles.themeToggle}
      onClick={toggleTheme}
      aria-label={hydrated ? (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode') : 'Toggle color theme'}
      title={hydrated ? (theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode') : 'Toggle color theme'}
      aria-pressed={theme === 'dark'}
      data-testid="theme-toggle"
    >
      <span aria-hidden="true">{hydrated ? (theme === 'dark' ? '☀' : '☾') : '◐'}</span>
      <span>{hydrated ? (theme === 'dark' ? 'Light' : 'Dark') + ' mode' : 'Theme'}</span>
    </button>
  );
}
