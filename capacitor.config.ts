import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Android shell configuration.
 *
 * The Android app is a native host for the hosted storefront, not a second
 * copy of it. Every route in this application is server-rendered and dynamic,
 * sessions are HttpOnly cookies, and prices, stock and order totals are
 * decided by server actions — so the shop *is* the server, and the only honest
 * way to ship it on Android without duplicating that logic is to let the
 * WebView talk to the real origin. See docs/ANDROID.md for the full argument
 * and what was rejected.
 *
 * What is native, and lives in MainActivity rather than here: back navigation,
 * App Links, the offline fallback, share intents and the FCM token handshake.
 * Those cannot be driven from the page, because the hosted bundle does not
 * include `@capacitor/core` and this shell deliberately does not ask it to.
 */

/**
 * The origin the app loads, and the only one it will navigate inside itself.
 *
 * Read from the environment because it is genuinely deployment-specific — the
 * public origin moves to the Vercel domain once that is final (see
 * docs/DEPLOYMENT-SPLIT.md) — and because a release build must never carry a
 * developer's machine in it. The value is baked into
 * `android/app/src/main/assets/capacitor.config.json` by `cap sync`, so
 * changing it means re-running sync and rebuilding, not editing a file on a
 * device.
 */
const origin = (process.env.MOBILE_APP_ORIGIN ?? 'https://vmi3483659.contaboserver.net')
  .trim()
  .replace(/\/+$/, '');

if (!/^https:\/\//.test(origin)) {
  // A cleartext or localhost origin in a shipped APK is a wiretap on every
  // customer's session cookie. Fail the build instead.
  throw new Error(
    `MOBILE_APP_ORIGIN must be an https:// origin, received "${origin}". ` +
      'Use `npm run android:dev` for a local server over adb reverse.',
  );
}

const { host } = new URL(origin);

const config: CapacitorConfig = {
  appId: 'com.uniquekitchen.app',
  /**
   * The launcher name. Deliberately "Unique", not "Unique Kitchen": the home
   * screen gives a label about ten characters before it elides, and the web
   * property keeps its full name. `android/app/src/main/res/values/strings.xml`
   * carries the same string for the title bar and the task switcher.
   */
  appName: 'Unique',
  webDir: 'mobile/shell',

  server: {
    url: origin,
    /**
     * Serve the local shell over https rather than Capacitor's custom scheme.
     * The WebView then treats shell and storefront as the same scheme, so the
     * session cookie — `Secure; HttpOnly; SameSite=Lax` — is sent on the first
     * storefront request instead of being dropped as cross-scheme.
     */
    androidScheme: 'https',
    /**
     * Our own origin only.
     *
     * This list is what stays *inside* the app; Capacitor sends everything
     * else to the system browser, which is exactly right for the two external
     * flows. Paystack's hosted payment page must not be framed by us, and Google
     * refuses OAuth in an embedded WebView outright (`disallowed_useragent`),
     * so both open in a Custom Tab and return through an App Link.
     */
    allowNavigation: [host],
  },

  android: {
    /**
     * No mixed content and no cleartext, in a shop that handles addresses and
     * payment redirects. The debug build relaxes neither; `android:dev` uses
     * `adb reverse` so that even local development is same-origin https.
     */
    allowMixedContent: false,
    captureInput: true,
    /**
     * Let the storefront's own CSS own the keyboard case: the checkout form
     * scrolls its fields into view, and having the WebView resize underneath
     * it as well makes the viewport jump twice.
     */
    webContentsDebuggingEnabled: false,
    backgroundColor: '#faf7f2',
  },
};

export default config;
