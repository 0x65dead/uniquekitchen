import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';

import { appConfig, brandConfig } from '@/lib/config';
import { currentUser } from '@/server/session';
import { issueHandoff } from '@/server/mobile-auth';
import {
  MOBILE_HANDOFF_COOKIE,
  verifyMobileHandoffCookie,
} from '@/lib/mobile-handoff-cookie';

/**
 * Where a mobile Google sign-in lands, in the system browser, once it has
 * succeeded.
 *
 * At this point the customer is genuinely signed in — the untouched
 * `/api/auth/google/callback` validated the OAuth state and started a session —
 * but the session cookie is in the Custom Tab's jar, not the app's WebView.
 * This route mints a single-use handoff bound to the challenge the app
 * committed to before the flow began, and offers it back to the app through a
 * private URI scheme.
 *
 * It is a route handler rather than a page because it has to delete a cookie,
 * which a server component cannot do.
 *
 * The page carries no script. A nonce-based CSP is applied by
 * `src/middleware.ts`, so an inline redirect would be blocked, and a custom
 * scheme generally needs a user gesture anyway. One clearly labelled link is
 * both the reliable path and the honest one: the customer can see where they
 * are being sent.
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function page(body: string, status = 200): NextResponse {
  // Minimal, self-contained, and readable with no network: this renders in a
  // browser tab that is about to be dismissed.
  return new NextResponse(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${brandConfig().name}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; padding:1.5rem;
         background:#faf7f2; color:#20231f; text-align:center;
         font:400 1rem/1.55 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  main { max-width:22rem; }
  h1 { margin:0 0 .5rem; font-size:1.4rem; color:#16362c;
       font-family:ui-serif, Georgia, serif; font-weight:600; }
  p { margin:0 0 1.75rem; color:#5d615a; font-size:.95rem; }
  a.cta { display:inline-flex; align-items:center; justify-content:center;
          min-height:48px; padding:0 1.75rem; border-radius:999px;
          background:#16362c; color:#faf7f2; font-weight:600; text-decoration:none; }
  @media (prefers-color-scheme: dark) {
    body { background:#13150f; color:#f3efe6; }
    h1 { color:#8fc0ab; } p { color:#a8aba3; }
  }
</style></head><body><main>${body}</main></body></html>`,
    {
      status,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        // Never cached: it carries a one-time token.
        'cache-control': 'no-store, private',
        // The link on this page carries a one-time token; no referrer
        // should accompany any navigation away from it.
        'referrer-policy': 'no-referrer',
      },
    },
  );
}

export async function GET(): Promise<NextResponse> {
  const store = await cookies();
  const handoff = verifyMobileHandoffCookie(store.get(MOBILE_HANDOFF_COOKIE)?.value);

  // No valid cookie means this is not a mobile flow — somebody opened the URL
  // directly, or the ten-minute window lapsed. Send them to the account page
  // in the browser they are already signed in on.
  if (!handoff) {
    return NextResponse.redirect(new URL('/account', appConfig().url));
  }

  const user = await currentUser();
  if (!user) {
    const response = NextResponse.redirect(new URL('/signin?google=failed', appConfig().url));
    response.cookies.delete(MOBILE_HANDOFF_COOKIE);
    return response;
  }

  const issued = await issueHandoff(user.id, handoff.challenge, handoff.nextPath);

  // The token travels in a private-scheme URL. It is safe there because it is
  // single-use, expires in ninety seconds, and is worthless without the
  // verifier the app never transmitted.
  const deepLink =
    `unique://auth/claim?token=${encodeURIComponent(issued.token)}`;

  const response = page(`
    <h1>Signed in</h1>
    <p>Tap below to return to the ${brandConfig().name} app.</p>
    <a class="cta" href="${deepLink}">Open the app</a>
  `);
  // Spent as far as the browser is concerned; the row in the database is now
  // the only state, and it is single-use.
  response.cookies.delete(MOBILE_HANDOFF_COOKIE);
  return response;
}
