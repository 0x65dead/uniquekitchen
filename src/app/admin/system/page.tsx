import { inspectConfig, paymentProviderConfig, paymentProviderLabel } from '@/lib/config';
import { query } from '@/lib/db';
import { requireStaff } from '@/server/session';

export const dynamic = 'force-dynamic';

/**
 * How the provider was chosen, in words an operator can act on.
 *
 * `inferred` is reported as such rather than hidden: a deployment paying
 * through a provider nobody named is working by luck, and the fix is one
 * environment variable.
 */
const PROVIDER_SOURCE_NOTE = {
  explicit: 'selected explicitly with PAYMENT_PROVIDER',
  inferred: 'inferred from the credentials present — set PAYMENT_PROVIDER to make it explicit',
  default: 'no provider selected',
} as const;

export default async function SystemPage() {
  await requireStaff();

  const issues = inspectConfig();
  const counts = await query<{ status: string; count: number }>(
    `SELECT status, COUNT(*)::int count FROM notifications GROUP BY status ORDER BY status`,
  );

  // Read separately from `inspectConfig` so the panel states what the server
  // will actually do, not merely what is wrong with it. An operator looking at
  // this page after switching providers wants to see the provider and the
  // environment, even when there is nothing to warn about.
  let payments: ReturnType<typeof paymentProviderConfig> | null = null;
  let paymentsError: string | null = null;
  try {
    payments = paymentProviderConfig();
  } catch (error) {
    paymentsError = (error as Error).message;
  }

  return (
    <div className="uk-container uk-container--wide">
      <p className="uk-eyebrow">Admin</p>
      <h1>System health</h1>

      <section className="uk-card" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <h2>Payments</h2>
        {paymentsError !== null || payments === null ? (
          <p>
            <strong>ERROR</strong> · PAYMENT_PROVIDER: {paymentsError}
          </p>
        ) : (
          <ul>
            <li>
              Provider: <strong>{paymentProviderLabel(payments.provider)}</strong>{' '}
              {payments.provider === null ? '' : `(${payments.provider})`} —{' '}
              {PROVIDER_SOURCE_NOTE[payments.source]}
            </li>
            <li>
              Environment: <strong>{payments.environment}</strong>
              {payments.environment === 'sandbox'
                ? ' — no real money settles in sandbox'
                : ' — live payments'}
            </li>
            <li>
              Credentials:{' '}
              <strong>{payments.configured ? 'complete' : 'incomplete'}</strong>
              {payments.configured
                ? ''
                : ` — ${payments.issue.variable}: ${payments.issue.message}`}
            </li>
            <li>
              Charged in: {payments.currency} ({payments.country})
            </li>
          </ul>
        )}
      </section>

      <section className="uk-card" style={{ padding: '1rem', marginBottom: '1rem' }}>
        <h2>Configuration</h2>
        {issues.length ? (
          <ul>
            {issues.map((i) => (
              <li key={i.variable}>
                <strong>{i.severity.toUpperCase()}</strong> · {i.variable}: {i.message}
              </li>
            ))}
          </ul>
        ) : (
          <p>Required configuration checks passed.</p>
        )}
      </section>

      <section className="uk-card" style={{ padding: '1rem' }}>
        <h2>Notification queue</h2>
        <ul>
          {counts.map((c) => (
            <li key={c.status}>
              {c.status}: {c.count}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
