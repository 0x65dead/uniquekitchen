import type { NextConfig } from 'next';

/**
 * Next.js configuration.
 *
 * Two things are decided here that are easy to get wrong later: which remote
 * hosts may serve images, and which security headers every response carries.
 *
 * The Content-Security-Policy is deliberately *not* here. A useful CSP for an
 * app that server-renders needs a per-request nonce, which a static header
 * cannot express; it is set in `src/middleware.ts` instead. Putting a
 * script-src here would either be so loose as to be decorative
 * (`'unsafe-inline'`) or break hydration outright.
 */

/**
 * The media gateway, taken from the public variable the browser already sees in
 * every image URL.
 *
 * When it is unset, `remotePatterns` stays empty and `next/image` refuses
 * remote URLs. That is the correct failure: an unconfigured deployment shows
 * the "media is not configured" state rather than emitting broken <img> tags,
 * and a wildcard here would let any host proxy images through our optimiser.
 */
function mediaGatewayPattern(): { protocol: 'https'; hostname: string; pathname: string }[] {
  const raw = process.env.NEXT_PUBLIC_MEDIA_GATEWAY?.trim();
  if (!raw) return [];

  // Accept either a bare hostname or a full origin, since both forms appear in
  // Pinata's own dashboard.
  let hostname: string;
  try {
    hostname = new URL(raw.includes('://') ? raw : `https://${raw}`).hostname;
  } catch {
    // A malformed value must not take the build down; the gateway simply
    // counts as unconfigured and inspectConfig() reports it.
    return [];
  }
  if (!hostname) return [];

  return [{ protocol: 'https', hostname, pathname: '/ipfs/**' }];
}

/**
 * Headers that are safe to set unconditionally.
 *
 * HSTS is included even though it does nothing over plain HTTP — browsers
 * ignore it there — so that a deployment behind TLS is protected without
 * anyone remembering to add it.
 */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Receipts and order pages must never be framed by a third party; this is
  // the legacy companion to CSP's frame-ancestors.
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  {
    // Nothing in this application uses these. Photo upload uses a file input,
    // which is unaffected by the camera policy.
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,

  /**
   * React's `<ViewTransition>`, which is what will let a product card keep its
   * image while becoming a product page.
   *
   * **Off, and the reason is a measurement.** Turning this flag on swaps in a
   * React DOM build that carries ViewTransition support, and that costs
   * **12 kB gzipped in the shared framework chunk of every route** — measured
   * on the same tree, same commit, flag the only difference:
   *
   *     viewTransition: true   -> 115 kB shared (66.2 + 46.3 + 2.1)
   *     viewTransition: false  -> 103 kB shared (45.8 + 54.2 + 2.6)
   *
   * That 12 kB was the whole of Phase 1's first-load regression. Every component
   * the phase added — the sheet, the drag arithmetic, the toast, the optimistic
   * cart, the progress bar, the collapsing header, the skeletons — comes to
   * about 1 kB between them.
   *
   * What the flag currently buys is a cross-fade between routes. The thing worth
   * 12 kB is the shared-element morph, and that is Phase 4 work which does not
   * exist yet. So the plumbing stays — the `::view-transition-*` rules in
   * globals.css are inert without it, exactly as they are in a browser that
   * lacks the API — and the flag goes back on in Phase 4, where the morph can be
   * put on a real phone and judged against 12 kB on a metered connection.
   *
   * Flipping this one boolean is the entire change in either direction.
   */
  // In Next.js 16, viewTransition is a top-level config option.
  viewTransition: false,

  // The version banner is free reconnaissance for anyone scanning for known
  // framework vulnerabilities.
  poweredByHeader: false,

  /**
   * Where compiled output goes. Normally `.next`.
   *
   * The override exists because a build and a running server share this
   * directory. A `next build` — or a `next dev` in the same checkout — replaces
   * the chunks a running `next start` already holds in memory, and that server
   * then serves HTML referencing hashes no longer on disk. Every script and
   * stylesheet 400s, the page renders unstyled and unhydrated, and the symptom
   * looks exactly like an application bug: forms stop reacting, because nothing
   * hydrated to react with.
   *
   * Pointing a verification build at its own directory makes it immune to
   * whatever else is happening in the checkout. `npm run e2e` does that.
   */
  distDir: process.env.NEXT_DIST_DIR ?? '.next',

  images: {
    remotePatterns: mediaGatewayPattern(),
    // Product photography is the main thing on the page; AVIF first is a real
    // bandwidth saving on Nigerian mobile connections.
    formats: ['image/avif', 'image/webp'],
  },

  /**
   * `pg` opens sockets and `pdfkit` reads its own font files from disk at
   * runtime. Bundling either one breaks it — pdfkit's built-in AFM fonts stop
   * resolving — so both stay external and are required from node_modules.
   */
  serverExternalPackages: ['pg', 'pdfkit'],

  /**
   * Strip `console.log` from production bundles while keeping `warn` and
   * `error`. Defence in depth behind the `no-console` lint rule: a stray debug
   * line that reaches main must not be what puts payment data in a log.
   */
  compiler: {
    removeConsole: process.env.NODE_ENV === 'production' ? { exclude: ['error', 'warn'] } : false,
  },

  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      /*
       * Fonts are the one thing under `public/` worth caching hard. Everything
       * there is served `max-age=0` by default, so the subset files were being
       * revalidated on every visit — on a connection where a round trip costs
       * 150 ms, for a file that has never changed.
       *
       * `immutable` is safe here only because the filename is a promise: these
       * names are not content-hashed, so **a changed font must be given a new
       * filename**, never edited in place. A client that cached the old name
       * would otherwise hold it for a year.
       *
       * The same promise now has to be kept for `/brand/` below, which the
       * production build added on the same terms. Those files are the ones an
       * owner is most likely to replace in place — a new logo, a new OG image
       * — so treat a brand asset change as a rename, not an edit.
       */
      {
        source: '/fonts/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/brand/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      /*
       * The manifest is deliberately not immutable: it is small, it is read
       * once at install time, and an hour of staleness is the price of being
       * able to correct an icon or a theme colour without renaming the file.
       */
      {
        source: '/manifest.webmanifest',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=3600, stale-while-revalidate=86400' }],
      },
    ];
  },
};

export default nextConfig;
