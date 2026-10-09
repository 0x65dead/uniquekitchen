/**
 * Per-request security headers that a static header cannot express.
 *
 * `next.config.ts` carries the headers that are the same on every response.
 * Content-Security-Policy is not one of them: a useful policy for a
 * server-rendered app needs a fresh nonce per request, so it is built here.
 *
 * The nonce reaches Next.js through the *request* headers. Next reads the
 * `Content-Security-Policy` header off the incoming request, extracts the
 * nonce, and stamps it onto the framework's own inline scripts — which is why
 * the header is set on both the request and the response.
 */

import { NextResponse, type NextRequest } from 'next/server';
import { isProduction, publicConfig } from '@/lib/config';

/** 128 bits, base64. `crypto` and `btoa` are both standard in the Edge runtime. */
function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function buildPolicy(
  nonce: string,
  development: boolean,
  secureRequest: boolean,
): string {
  // Images come from our own origin and from the IPFS gateway. Listing the
  // gateway explicitly rather than allowing `https:` means a compromised
  // component cannot beacon out through an <img> to an arbitrary host.
  const gateway = publicConfig.mediaGateway ? `https://${publicConfig.mediaGateway}` : '';

  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    // 'strict-dynamic' lets a nonced script load the chunks it needs without
    // enumerating every filename, and tells modern browsers to ignore the
    // host-source fallback that older ones need.
    'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"],
    // Styles cannot be nonced reliably: Next injects stylesheets during
    // development and React writes `style` attributes for things like aspect
    // ratios. 'unsafe-inline' for styles alone does not permit script
    // execution, which is the risk that matters.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:', gateway].filter(Boolean),
    'font-src': ["'self'", 'data:'],
    // The browser uploads file bytes directly to Pinata using a short-lived
    // server-signed URL. Keep this exact host allow-listed rather than widening
    // connect-src to https:, which would let a compromised client beacon data
    // to arbitrary origins.
    'connect-src': ["'self'", 'https://uploads.pinata.cloud'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    // Checkout posts to this origin only. The payment provider is reached by a
    // server-side redirect, not by posting a form at it from the browser.
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'frame-src': ["'self'"],
  };

  if (development) {
    // The dev server compiles and hot-reloads over eval and a websocket.
    // Neither is present in a production build.
    directives['script-src']!.push("'unsafe-eval'");
    directives['connect-src']!.push('ws:', 'wss:');
  } else if (secureRequest) {
    // Only upgrade insecure subresources when the original request is HTTPS.
    // This preserves the production CSP behind Caddy while allowing direct
    // HTTP access to the Next server during diagnostics.
    directives['upgrade-insecure-requests'] = [];
  }

  return Object.entries(directives)
    .map(([directive, values]) => (values.length ? `${directive} ${values.join(' ')}` : directive))
    .join('; ');
}

export function middleware(request: NextRequest): NextResponse {
  const nonce = newNonce();
  const secureRequest =
    request.nextUrl.protocol === 'https:' ||
    request.headers.get('x-forwarded-proto') === 'https';
  const policy = buildPolicy(nonce, !isProduction(), secureRequest);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: [
    /*
     * Everything except the paths that are served straight from disk and carry
     * no markup to protect. Skipping them keeps the middleware off the hot path
     * for static assets.
     */
    {
      source: '/((?!_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png|robots.txt|sitemap.xml).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
