import Link from 'next/link';

import { browseHref, paginationRange } from '@/lib/browse';
import type { SearchInput } from '@/lib/validation';

import styles from './Pagination.module.css';

interface PaginationProps {
  path: string;
  input: SearchInput;
  page: number;
  pageCount: number;
}

interface StepProps {
  href: string | null;
  rel: 'prev' | 'next';
  label: string;
  glyph: string;
}

/**
 * Previous/next. At the ends it renders as an inert span rather than
 * disappearing, so the control keeps its width and the page numbers do not
 * shift sideways under the thumb as you page through results.
 */
function Step({ href, rel, label, glyph }: StepProps) {
  const body = (
    <>
      {rel === 'prev' ? <span aria-hidden="true">{glyph}</span> : null}
      <span className={styles.stepLabel}>{label}</span>
      {rel === 'next' ? <span aria-hidden="true">{glyph}</span> : null}
    </>
  );

  if (!href) {
    return (
      <span className={`${styles.step} ${styles.disabled}`} aria-hidden="true">
        {body}
      </span>
    );
  }

  return (
    <Link className={styles.step} href={href} rel={rel}>
      {body}
    </Link>
  );
}

/**
 * Pagination as links, not buttons.
 *
 * Every page of the catalogue has its own URL, so a result set can be shared,
 * opened in a new tab, reached with the back button and crawled — none of which
 * a click handler that mutates client state would give us.
 */
export function Pagination({ path, input, page, pageCount }: PaginationProps) {
  const range = paginationRange(page, pageCount);
  if (!range.length) return null;

  return (
    <nav className={styles.pagination} aria-label="Pagination">
      <Step
        href={page > 1 ? browseHref(path, input, { page: page - 1 }) : null}
        rel="prev"
        label="Previous"
        glyph="‹"
      />

      <ol className={styles.pages}>
        {range.map((value, index) =>
          value === null ? (
            // An elision has no identity of its own, so it borrows the page
            // before it — unique, because two elisions never sit side by side.
            <li key={`gap-${range[index - 1] ?? 'start'}`} className={styles.gap} aria-hidden="true">
              …
            </li>
          ) : (
            <li key={value}>
              {value === page ? (
                <span className={`${styles.page} ${styles.current}`} aria-current="page">
                  {value}
                </span>
              ) : (
                <Link
                  className={styles.page}
                  href={browseHref(path, input, { page: value })}
                  aria-label={`Page ${value}`}
                >
                  {value}
                </Link>
              )}
            </li>
          ),
        )}
      </ol>

      <Step
        href={page < pageCount ? browseHref(path, input, { page: page + 1 }) : null}
        rel="next"
        label="Next"
        glyph="›"
      />
    </nav>
  );
}
