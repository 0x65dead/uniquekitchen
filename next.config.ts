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
 * The backend origin, when this deployment does not own the data plane.
 *
 * The same checkout is deployed twice: once on the VPS, which owns PostgreSQL,
 * the Paystack webhook, the Pinata credentials, the mail queue and the scheduled
 * sweeps; and once on Vercel, which owns the browser-facing frontend. Setting
 * `BACKEND_ORIGIN` is what tells a deployment it is the second kind, and every
 * `/api/*` request it receives is then forwarded to the first.
 *
 * Forwarding rather than calling across origins is the whole point. A rewrite
 * is server-side, so the browser only ever sees its own origin: session
 * cookies stay first-party with no SameSite relaxation, no CORS preflight is
 * involved, and the CSP in `src/middleware.ts` keeps `connect-src 'self'`
 * instead of having to name a second host. None of the application code knows
 * or cares which deployment it is running in.
 *
 * Unset — the VPS, and every local checkout — returns no rewrites at all, so
 * the single-origin deployment behaves exactly as it did before.
 */
function backendOrigin(): string | null {
  const raw = process.env.BACKEND_ORIGIN?.trim();
  if (!raw) return null;

  try {
    // Accept a bare hostname as well as a full origin; a paste from the Vercel
    // dashboard is as likely to be one as the other.
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    // Path, query and trailing slash are dropped: this is an origin, and a
    // stray one would be concatenated into every forwarded URL.
    return `${url.protocol}//${url.host}`;
  } catch {
    // A malformed value must not take the build down. The frontend then serves
    // its own API routes, which is the pre-split behaviour.
    return null;
  }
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
   * Standalone output, opt-in only.
   *
   * `UK_STANDALONE=1` makes `next build` emit `.next/standalone/server.js`
   * with a pruned copy of node_modules beside it — a single directory a
   * host can run with nothing but Node.js, which is what cPanel's
   * "Setup Node.js App" needs (see docs/cpanel/ and
   * deploy/cpanel/build-cpanel.sh).
   *
   * It is deliberately not the default. Vercel ignores `output` either way,
   * but the VPS release flow (deploy/build-release.sh) serves a full
   * `.next` build with `next start`, and switching that output shape
   * unconditionally would change what every existing deployment produces
   * for the sake of one new host. Opt-in keeps the existing flows
   * byte-identical; the cPanel build script is the only thing that sets it.
   */
  output: process.env.UK_STANDALONE === '1' ? 'standalone' : undefined,

  /**
   * Route-level shared-element transitions are intentionally not enabled.
   * The installed Next.js 16 config API does not expose a supported flag for
   * this app's current transition experiment, so keep the related CSS inert
   * instead of setting an unsupported config key.
   */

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

  /**
   * Data plane forwarding for the frontend deployment. See `backendOrigin()`.
   *
   * `beforeFiles` matters: the frontend is built from this same repository, so
   * it carries its own compiled copy of every route under `src/app/api`. A
   * rewrite in `afterFiles` would never fire, because the local route would
   * match first — and the frontend would answer with a handler that has no
   * database, no payment credentials and no mail transport behind it.
   * `beforeFiles` runs ahead of that filesystem check, so the backend wins.
   *
   * Only `/api/*` moves. Pages, server actions and static assets are rendered
   * and served by whichever deployment received the request, which is what
   * makes Vercel a frontend host rather than a reverse proxy.
   */
  async rewrites() {
    const backend = backendOrigin();
    if (!backend) return [];

    return {
      beforeFiles: [{ source: '/api/:path*', destination: `${backend}/api/:path*` }],
      afterFiles: [],
      fallback: [],
    };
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
