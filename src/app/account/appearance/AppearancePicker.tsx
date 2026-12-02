'use client';

import { useState } from 'react';

import styles from './page.module.css';

/**
 * The three theme choices, Glovo's Appearance screen as a web page.
 *
 * The mechanism is the one the site already has — no new theme system:
 * `layout.tsx` bootstraps `document.documentElement.dataset.theme` before
 * first paint from the `uk-theme` localStorage key (falling back to the
 * system preference), and tokens.css keys its dark palette off that
 * attribute. So "Light" and "Dark" write the key, "System settings" removes
 * it, and each choice also updates the attribute immediately so the page
 * re-themes under the customer's thumb instead of on the next load.
 */

type ThemeMode = 'light' | 'dark' | 'system';

const STORAGE_KEY = 'uk-theme';

const OPTIONS: readonly { mode: ThemeMode; label: string }[] = [
  { mode: 'light', label: 'Light mode' },
  { mode: 'dark', label: 'Dark mode' },
  { mode: 'system', label: 'System settings' },
];

function systemTheme(): 'light' | 'dark' {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function storedMode(): ThemeMode {
  // Runs as the useState initialiser, the same pattern ThemeToggle uses:
  // on the server there is no storage to read, and the client's first
  // render corrects from the key the bootstrap script already applied.
  if (typeof window === 'undefined') return 'system';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Storage unavailable (private mode, blocked cookies): the attribute
    // still changes for this visit, which is the documented fallback.
  }
  return 'system';
}

function applyMode(mode: ThemeMode) {
  try {
    if (mode === 'system') window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // See storedMode — the live attribute below is not best-effort.
  }
  document.documentElement.dataset.theme = mode === 'system' ? systemTheme() : mode;
}

/** A phone, drawn the way the rest of the site draws icons. */
function PhoneIllustration() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="7" y="2.5" width="10" height="19" rx="2.4" />
      <path d="M10.5 5.5h3" />
      <path d="M10 18.6h4" />
    </svg>
  );
}

export function AppearancePicker() {
  const [mode, setMode] = useState<ThemeMode>(storedMode);

  function choose(next: ThemeMode) {
    setMode(next);
    applyMode(next);
  }

  return (
    <div className={styles.cards} role="radiogroup" aria-label="App theme">
      {OPTIONS.map(({ mode: option, label }) => {
        const selected = mode === option;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            className={selected ? `${styles.card} ${styles.cardSelected}` : styles.card}
            onClick={() => choose(option)}
          >
            <span className={styles.cardIllustration} aria-hidden="true">
              <PhoneIllustration />
            </span>
            <span className={styles.cardLabel}>{label}</span>
            <span className={selected ? `${styles.radio} ${styles.radioSelected}` : styles.radio} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
