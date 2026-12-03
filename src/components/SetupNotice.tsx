import { isDatabaseConfigured } from '@/server/health';
import { isProduction } from '@/lib/config';

import styles from './SetupNotice.module.css';

/**
 * The banner a deployment shows before it has been configured.
 *
 * This is the honest alternative to a storefront that looks stocked but is not.
 * It states plainly which variable is missing and where the instructions are,
 * and it names nothing secret — a variable's name is not a credential.
 *
 * It disappears the moment the database is configured, so a live shop never
 * sees it.
 */
export function SetupNotice() {
  // A setup aid for local development only. A production build never shows
  // visitors the shop's wiring instructions, configured or not.
  if (isProduction()) return null;
  if (isDatabaseConfigured()) return null;

  return (
    <aside className={styles.notice} role="status">
      <div className={`uk-container ${styles.inner}`}>
        <strong>This shop is not connected to its database yet.</strong>
        <span>
          Set <code>DATABASE_URL</code>, then run <code>npm run db:migrate</code> and{' '}
          <code>npm run db:seed</code>. Full instructions are in{' '}
          <code>docs/ENVIRONMENT.md</code>. Nothing below is real inventory.
        </span>
      </div>
    </aside>
  );
}
