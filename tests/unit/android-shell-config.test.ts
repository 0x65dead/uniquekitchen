import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The Android shell's origin contract.
 *
 * `capacitor.config.ts` decides, at build time, which origin ends up compiled
 * into the APK — the WebView's start URL, the only host it will navigate
 * inside itself, and (through app/build.gradle) the App Links host. A mistake
 * here is not a broken build; it is a shipped binary that talks to the wrong
 * server, or over cleartext, and nobody notices until a customer's session is
 * on somebody else's wire.
 *
 * These tests exist because that file is only otherwise exercised by a full
 * Gradle build, which is far too slow a feedback loop for a rule this cheap to
 * get wrong.
 */

const ORIGINAL = process.env.MOBILE_APP_ORIGIN;

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.MOBILE_APP_ORIGIN;
  else process.env.MOBILE_APP_ORIGIN = ORIGINAL;
  vi.resetModules();
});

/** Re-import with a fresh module registry so the top-level read runs again. */
async function loadConfig() {
  vi.resetModules();
  const loaded = await import('../../capacitor.config');
  return loaded.default;
}

describe('android shell configuration', () => {
  it('names the app "Unique" for the launcher', async () => {
    process.env.MOBILE_APP_ORIGIN = 'https://shop.example';
    const config = await loadConfig();
    // Not "Unique Kitchen": a launcher label elides at about ten characters.
    expect(config.appName).toBe('Unique');
  });

  it('uses a stable reverse-domain application id', async () => {
    process.env.MOBILE_APP_ORIGIN = 'https://shop.example';
    const config = await loadConfig();
    expect(config.appId).toBe('com.uniquekitchen.app');
  });

  it('loads the configured origin', async () => {
    process.env.MOBILE_APP_ORIGIN = 'https://shop.example';
    const config = await loadConfig();
    expect(config.server?.url).toBe('https://shop.example');
  });

  it('drops a trailing slash so forwarded paths do not double it', async () => {
    process.env.MOBILE_APP_ORIGIN = 'https://shop.example/';
    const config = await loadConfig();
    expect(config.server?.url).toBe('https://shop.example');
  });

  it('allows navigation to the storefront host and nothing else', async () => {
    process.env.MOBILE_APP_ORIGIN = 'https://shop.example';
    const config = await loadConfig();
    // One host. Everything else — Paystack's checkout page, Google's consent
    // screen — leaves for a Custom Tab, so no third-party page ever runs in
    // the WebView that holds the session cookie.
    expect(config.server?.allowNavigation).toEqual(['shop.example']);
  });

  it('refuses a cleartext origin', async () => {
    process.env.MOBILE_APP_ORIGIN = 'http://shop.example';
    // An APK shipped against http:// is a wiretap on every customer's
    // session. The build must fail, not warn.
    await expect(loadConfig()).rejects.toThrow(/must be an https:\/\/ origin/);
  });

  it('refuses a localhost origin', async () => {
    process.env.MOBILE_APP_ORIGIN = 'http://localhost:3000';
    await expect(loadConfig()).rejects.toThrow(/must be an https:\/\/ origin/);
  });

  it('serves the local shell over https so the session cookie survives', async () => {
    process.env.MOBILE_APP_ORIGIN = 'https://shop.example';
    const config = await loadConfig();
    // The session cookie is Secure; a custom scheme for local assets would
    // make the shell and the storefront different schemes, and the cookie
    // would not be sent on the first storefront request.
    expect(config.server?.androidScheme).toBe('https');
  });

  it('does not permit mixed content', async () => {
    process.env.MOBILE_APP_ORIGIN = 'https://shop.example';
    const config = await loadConfig();
    expect(config.android?.allowMixedContent).toBe(false);
  });

  it('keeps WebView debugging off', async () => {
    process.env.MOBILE_APP_ORIGIN = 'https://shop.example';
    const config = await loadConfig();
    // Debuggable WebView contents would expose a signed-in customer's session
    // to any machine the handset is plugged into.
    expect(config.android?.webContentsDebuggingEnabled).toBe(false);
  });
});
