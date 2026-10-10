/**
 * The logout route.
 *
 * Signing out is the one flow where a silent failure is indistinguishable from
 * success to the person performing it: the page navigates, the header changes
 * on the next render, and nobody checks whether the cookie actually went. This
 * suite exists because it did not. The route previously answered a failed
 * database revoke by redirecting back to `/account` with the session cookie
 * untouched — the customer pressed Sign out and stayed signed in.
 *
 * So the assertions below are about the two guarantees in that order: the
 * browser stops holding a token, and the token stops working for anyone who
 * copied it. The first must hold even when the second cannot.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/config', () => ({
  appConfig: vi.fn(),
  isProduction: vi.fn(),
}));
vi.mock('@/server/session', () => ({
  endSession: vi.fn(),
}));

const { appConfig, isProduction } = await import('@/lib/config');
const { endSession } = await import('@/server/session');
const { SESSION_COOKIE } = await import('@/server/auth');

const { GET, POST } = await import('@/app/api/auth/logout/route');

const APP_URL = 'https://shop.test';

/** A form submission from a page on this site, as a browser sends it. */
function logoutRequest(headers: Record<string, string> = { 'sec-fetch-site': 'same-origin' }): Request {
  return new Request(`${APP_URL}/api/auth/logout`, { method: 'POST', headers });
}

/** The `Set-Cookie` the response sends for the session cookie, if any. */
function sessionCookieHeader(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${SESSION_COOKIE}=`));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(appConfig).mockReturnValue({
    url: APP_URL,
    name: 'Unique Kitchen',
    supportEmail: null,
    supportPhone: null,
  });
  vi.mocked(isProduction).mockReturnValue(true);
  vi.mocked(endSession).mockResolvedValue(undefined);
});

describe('POST /api/auth/logout', () => {
  it('revokes the session and sends the customer to a public page', async () => {
    const response = await POST(logoutRequest());

    expect(endSession).toHaveBeenCalledTimes(1);
    // 303 and not 307: the browser must follow with GET, because the home page
    // does not accept a POST.
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${APP_URL}/`);
  });

  it('expires the session cookie with the attributes it was issued with', async () => {
    const cookie = sessionCookieHeader(await POST(logoutRequest()));

    expect(cookie).toBeDefined();
    // A deletion the browser accepts has to match the original path, and has to
    // be in the past. `startSession` sets HttpOnly, Secure in production,
    // SameSite=Lax and Path=/.
    expect(cookie).toMatch(/Path=\//i);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Max-Age=0/i);
    expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/i);
    // And it must not be carrying a value forward.
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE}=;`));
  });

  it('omits Secure outside production, so logout works over plain HTTP locally', async () => {
    vi.mocked(isProduction).mockReturnValue(false);

    // A Secure cookie cannot be set over http://, so a development deployment
    // would be unable to clear the cookie it had issued without this.
    expect(sessionCookieHeader(await POST(logoutRequest()))).not.toMatch(/Secure/i);
  });

  it('still signs the browser out when the database revoke fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(endSession).mockRejectedValue(new Error('connection terminated'));

    const response = await POST(logoutRequest());

    // This is the regression. A failed revoke leaves the token live in the
    // sessions table, which is an operator problem — but the customer who
    // pressed the button has to end up signed out of this browser regardless.
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${APP_URL}/`);
    expect(sessionCookieHeader(response)).toMatch(/Max-Age=0/i);
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('leaks nothing about the session when the revoke fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(endSession).mockRejectedValue(new Error('token_hash a1b2c3 not found'));

    const response = await POST(logoutRequest());
    const body = await response.text();

    // The response is a redirect and says nothing either way: a caller probing
    // this endpoint learns the same thing from a success and from a failure.
    expect(body).not.toMatch(/a1b2c3/);
    expect(body).not.toMatch(/token/i);
    consoleError.mockRestore();
  });

  it('never caches the response', async () => {
    const response = await POST(logoutRequest());
    expect(response.headers.get('cache-control')).toMatch(/no-store/);
  });

  it('refuses a submission from another site without touching the session', async () => {
    const response = await POST(logoutRequest({ 'sec-fetch-site': 'cross-site' }));

    expect(response.status).toBe(403);
    expect(endSession).not.toHaveBeenCalled();
  });

  it('accepts a submission from a browser that sends no fetch metadata', async () => {
    // The cookie is SameSite=Lax, so this is already safe; rejecting it would
    // only break sign-out on an older browser.
    const response = await POST(logoutRequest({}));

    expect(response.status).toBe(303);
    expect(endSession).toHaveBeenCalledTimes(1);
  });

  it('redirects to the request origin when APP_URL is unset', async () => {
    vi.mocked(appConfig).mockImplementation(() => {
      throw new Error('APP_URL is required');
    });

    const response = await POST(logoutRequest());

    // A missing environment variable must not be the reason somebody cannot
    // sign out.
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${APP_URL}/`);
  });
});

describe('GET /api/auth/logout', () => {
  it('refuses to end a session by GET', async () => {
    const response = GET();

    // A prefetcher, a link scanner or a browser preloading a link all issue
    // GETs nobody asked for. None of them may sign a customer out.
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('POST');
    expect(endSession).not.toHaveBeenCalled();
  });
});
