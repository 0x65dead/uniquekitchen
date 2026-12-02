import Link from 'next/link';

import styles from './EmptyState.module.css';

/**
 * What a page shows when it has nothing to show.
 *
 * Distinct from an error: nothing has gone wrong, there is simply no data yet.
 * Always offers a way onward, because a dead end is where a shopper leaves.
 */
export function EmptyState({
  title,
  description,
  actionHref,
  actionLabel,
  tone = 'neutral',
}: {
  title: string;
  description?: string;
  actionHref?: string;
  actionLabel?: string;
  tone?: 'neutral' | 'setup';
}) {
  return (
    <div className={styles.empty} data-tone={tone}>
      <img className={styles.art} src="/images/no-item.svg" alt="" aria-hidden="true" />
      <h2 className={styles.title}>{title}</h2>
      {description ? <p className={styles.description}>{description}</p> : null}
      {actionHref && actionLabel ? (
        <Link className="uk-button" href={actionHref}>
          {actionLabel}
        </Link>
      ) : null}
    </div>
  );
}
