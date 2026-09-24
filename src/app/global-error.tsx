'use client';

/**
 * The last resort: an error thrown by the root layout itself.
 *
 * This boundary replaces <html> entirely, so it cannot use the site header,
 * the stylesheet, or anything else the layout provides. Everything it needs is
 * inline — which is precisely why it is kept to plain markup and a handful of
 * system-font rules.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en-NG">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          padding: '2rem',
          background: '#faf7f2',
          color: '#171310',
          fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        }}
      >
        <main style={{ maxWidth: '34rem', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.5rem', margin: '0 0 0.75rem' }}>Unique Kitchen is offline</h1>
          <p style={{ margin: '0 0 1.5rem', lineHeight: 1.6, color: '#4a4038' }}>
            We hit an error we could not recover from. Please try again in a moment.
            {error.digest ? ` Reference ${error.digest}.` : ''}
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              minHeight: '44px',
              padding: '0 1.5rem',
              border: 0,
              borderRadius: '0.375rem',
              background: '#16362c',
              color: '#faf7f2',
              fontSize: '1rem',
              cursor: 'pointer',
            }}
          >
            Reload
          </button>
        </main>
      </body>
    </html>
  );
}
