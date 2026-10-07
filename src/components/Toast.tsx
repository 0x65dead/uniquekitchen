'use client';

/**
 * Transient confirmations.
 *
 * The problem this solves is specific. Adding something to the cart currently
 * says so in a sentence underneath the button — which is correct, is announced
 * politely, and is invisible to anyone whose thumb is over it or whose eye is on
 * the cart icon at the top of the screen. A toast puts the confirmation where
 * attention already is and takes itself away again.
 *
 * It is never the only confirmation. The inline `role="status"` message in each
 * form stays exactly where it is, because that is what a browser running no
 * JavaScript renders, and because two polite announcements of the same fact are
 * cheaper than one that sometimes does not happen.
 *
 * ── On the live region ────────────────────────────────────────────────────
 *
 * The region is rendered empty from the first paint rather than mounted when a
 * toast appears. A live region that arrives at the same moment as its content is
 * not reliably announced — the screen reader has nothing registered to watch —
 * and the bug is invisible to anyone not using one.
 *
 * `polite`, never `assertive`: a cart confirmation is not worth cutting off a
 * sentence someone is in the middle of hearing.
 *
 * `aria-live="polite"` and no `role="status"`, deliberately. The two are
 * equivalent for announcement — `status` has an implicit live value of polite —
 * but the role also puts a second thing called "status" in the accessibility
 * tree, next to the one each form already renders under its own button. That is
 * wrong twice over: a screen-reader user enumerating statuses finds a permanent
 * empty one, and `getByRole('status')` stops identifying the form's own message.
 * Six end-to-end tests caught the second half of that; the first half was the
 * real problem.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import styles from './Toast.module.css';

export interface ToastAction {
  label: string;
  /** Runs on tap. The toast dismisses itself first so the UI is never stuck. */
  onAction: () => void;
}

export interface ToastInput {
  message: string;
  tone?: 'ok' | 'error';
  action?: ToastAction;
  /** Milliseconds on screen. An error stays longer because it asks to be read. */
  duration?: number;
}

interface ToastRecord extends ToastInput {
  id: number;
}

const ToastContext = createContext<(toast: ToastInput) => void>(() => {});

/** Raise a toast. A no-op outside the provider, so a component is never coupled to it. */
export function useToast(): (toast: ToastInput) => void {
  return useContext(ToastContext);
}

const DEFAULT_MS = 4000;
const ERROR_MS = 7000;
/** More than three stacked is a log, not a confirmation. */
const MAX_VISIBLE = 3;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (input: ToastInput) => {
      const id = nextId.current;
      nextId.current += 1;
      const duration = input.duration ?? (input.tone === 'error' ? ERROR_MS : DEFAULT_MS);

      setToasts((current) => [...current, { ...input, id }].slice(-MAX_VISIBLE));
      timers.current.set(
        id,
        window.setTimeout(() => dismiss(id), duration),
      );
    },
    [dismiss],
  );

  // A toast outliving its page would fire a timer against an unmounted tree.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) window.clearTimeout(timer);
      pending.clear();
    };
  }, []);

  const value = useMemo(() => push, [push]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className={styles.region} aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <div key={toast.id} className={styles.toast} data-tone={toast.tone ?? 'ok'}>
            <p className={styles.message}>{toast.message}</p>
            {toast.action ? (
              <button
                type="button"
                className={styles.action}
                onClick={() => {
                  dismiss(toast.id);
                  toast.action?.onAction();
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
            <button
              type="button"
              className={styles.dismiss}
              onClick={() => dismiss(toast.id)}
            >
              <span className="uk-visually-hidden">Dismiss</span>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
                <path
                  d="M6 6l12 12M18 6L6 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
