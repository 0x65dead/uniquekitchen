# Unique — the Android app

The launcher name is **Unique**. The web property stays *Unique Kitchen*; a home
screen elides a label at roughly ten characters, and "Unique Kitche…" is worse
than either name.

```
com.uniquekitchen.app   ·   minSdk 24 (Android 7)   ·   target/compile SDK 36
```

## What this is, and why

The app is a native host for the hosted storefront. It is not a second
implementation of the shop, and that is a decision about this repository rather
than a shortcut.

Three facts decided it:

- **Every route is dynamic.** A production build reports `ƒ` for all 56 routes;
  only `/sitemap.xml` is static. There is no page that renders without a
  database round trip.
- **Prices, stock and totals are decided by server actions.** `src/app/_actions`
  holds fifteen of them — cart, checkout, payment, reviews, addresses. They are
  posted to the page's own URL, not to `/api`, and they are where the
  server-authoritative pricing lives.
- **Sessions are `HttpOnly` cookies**, signed server-side, with `SameSite=Lax`.

A React Native client would therefore need a complete HTTP API built in front
of those server actions, and would have to re-express the pricing, promotion,
delivery-zone and stock-reservation rules in a second language to render
anything useful — which is precisely the duplication the brief forbids. The
WebView approach reuses all of it, and the `/api` surface it does need
(`/api/cart`, `/api/search/suggestions`, `/api/recommendations`, `/api/media/*`)
already exists.

What that costs, honestly: this is a WebView app. Scrolling and transitions are
the browser's, not a native list's. If the storefront's own mobile performance
is poor, the app is poor — the fix is in the web app, where it also helps every
mobile browser visitor.

### What is native

Everything a WebView does not do on its own, in
`android/app/src/main/java/com/uniquekitchen/app/`:

| | |
|---|---|
| `MainActivity` | back navigation through page history, deep links, offline fallback, Custom Tabs for external flows, window insets, `navigator.share` |
| `DeepLinks` | reducing any incoming link to a path on *our* origin — the security boundary, unit-tested |
| `UniqueApplication` | the notification channel, created before any notification can be dropped for want of one |
| `UniqueMessagingService` | inbound push and token rotation. Inert until Firebase is configured |
| `DeviceRegistration` | the seam where a token would be registered. **Not implemented** — see below |

The storefront is not modified for Android. Where the app needs the page to
cooperate — `navigator.share`, which Android's WebView does not implement —
`MainActivity` shims it onto a native share intent and injects the shim only on
our own origin. The same markup drives the browser's share sheet on the web and
Android's in the app.

## Build

Needs a JDK (17 or 21) and the Android SDK with platform 36 and build-tools
36.0.0. `deploy/android-build.sh` prints the exact install commands if either
is missing.

```bash
cp .env.android.example .env.android     # then export what you need
export MOBILE_APP_ORIGIN=https://your-production-origin

npm run android:build      # debug APK   → android/app/build/outputs/apk/debug/
npm run android:test       # JVM unit tests
npm run android:lint       # Android lint
npm run android:release    # release APK + AAB
```

Verified in this repository on 2026-10-11, against JDK 21.0.12 and SDK
platform 36 / build-tools 36.0.0:

| | |
|---|---|
| `:app:assembleDebug` | `BUILD SUCCESSFUL` — 5.4 MB |
| `:app:assembleRelease` | `BUILD SUCCESSFUL` — 1.9 MB, **unsigned** (no keystore in this repository) |
| `:app:bundleRelease` | `BUILD SUCCESSFUL` — `app-release.aab`, 2.5 MB |
| `:app:lintDebug` | passes with `abortOnError true` |
| `:app:testDebugUnitTest` | `DeepLinksTest` 10/10 |
| `tests/unit/android-shell-config.test.ts` | 10/10 under `npm test` |

R8 takes the APK from 5.4 MB to 1.9 MB. `aapt2 dump badging` on the release
artifact reports `package: name='com.uniquekitchen.app'`,
`application-label:'Unique'`, and no permission beyond those listed under
*Security* below.

### `MOBILE_APP_ORIGIN` is build-time, and must be https

One variable becomes three things that must agree: the WebView's start URL
(`capacitor.config.ts`), the App Links host in the manifest, and
`BuildConfig.STOREFRONT_ORIGIN`, which `MainActivity` compares every navigation
and every deep link against. Both the Gradle script and the Capacitor config
refuse a non-https value rather than defaulting, because an APK carrying
`http://` or a developer's laptop is a wiretap on every customer's session
cookie that happens to install cleanly.

Change it and rebuild. `cap sync` writes it into the APK's assets; there is no
file on the device to edit.

### Signing

No keystore is committed, and the release build does **not** fall back to the
debug key — it produces an unsigned artifact instead. A debug-signed release
installs, looks finished, and can never be updated on Play.

```bash
keytool -genkeypair -v -keystore unique-release.jks -alias unique \
    -keyalg RSA -keysize 4096 -validity 10000

export ANDROID_KEYSTORE_PATH=$PWD/unique-release.jks
export ANDROID_KEYSTORE_PASSWORD=... ANDROID_KEY_ALIAS=unique ANDROID_KEY_PASSWORD=...
npm run android:release
```

Keep that file somewhere it cannot be lost. Losing it means never publishing an
update to this listing again.

## App Links: the payment return depends on it

dLocal's hosted payment page cannot be framed, and Google refuses OAuth in an
embedded WebView outright (`disallowed_useragent`). Both therefore open in a
Custom Tab, and both come back by redirecting to an `https://` URL on the
storefront origin — `/orders/<number>/pay/return` for payment.

That redirect only re-enters the app if Android has verified the domain against
the app's signing certificate. Generate the file and publish it:

```bash
PLAY_SHA256=AA:BB:... deploy/android-assetlinks.sh > assetlinks.json
# publish at https://<origin>/.well-known/assetlinks.json, as application/json,
# no redirect
```

Until that file is live, `autoVerify` fails **silently**: the payment return
opens in the browser instead of the app. The order is still correct — the
browser return URL never marks an order paid, a verified webhook does — but the
customer is left looking at a confirmation page in Chrome rather than in the app.

With Play App Signing on, which is the default, the fingerprint a device sees is
Google's, not your keystore's. Take `PLAY_SHA256` from
**Play Console → Release → Setup → App signing**.

## Push notifications — awaiting configuration

Implemented on the device, and deliberately inert:

- `UniqueMessagingService` receives messages and posts them to the `orders`
  channel. It drops a payload with no title or body rather than inventing copy,
  and accepts only a **path** for the tap target, never a full URL — a push that
  could name its own origin would be a way to send a customer to an attacker's
  page from inside our own notification.
- `POST_NOTIFICATIONS` is requested only after sign-in, not at first launch.
  Android gives no third chance after two refusals.

Two things are missing, and neither can be invented:

1. **A Firebase project.** Download `google-services.json` into `android/app/`.
   Without it the Google Services Gradle plugin is not applied, Firebase never
   initialises, and the service is never constructed. Nothing crashes and
   nothing pretends to work.
2. **`POST /api/mobile/devices` on the backend**, which does not exist. The
   contract it needs:

   | | |
   |---|---|
   | Auth | the session cookie the WebView already holds; reject anonymous |
   | Body | `{ "token": string, "platform": "android" }` |
   | Store | `mobile_devices(id, customer_id, token UNIQUE, platform, created_at, last_seen_at)` |
   | Idempotent | upsert on `token`; a reinstall loop must not grow the table |
   | Rate limit | reuse `src/server/rate-limit.ts` |
   | On logout | delete the row, or the next owner of the handset gets the previous customer's order updates |
   | Sending | only from a real state change — the existing order-event ledger in `src/server/order-events.ts` is the correct trigger, not a cron sweep |

   `DeviceRegistration.onTokenRefreshed` is the seam that will call it. It
   currently logs that registration is unimplemented, and logs the token's
   *length* rather than the token: a push token is a capability, and logcat is
   readable by anyone with the handset plugged in.

This half was specified rather than written because the web application was
being actively edited by another contributor while this branch was built, and
adding a route and a migration into that would have collided. See
"Known limitations".

## Offline and poor networks

- A main-frame load failure shows the branded offline screen from
  `mobile/shell/index.html`, which renders with no network and no external
  request: colours inline, the mark drawn as a path, one retry button.
- A failed **subresource** — a product image on a weak connection — does not
  replace a page the customer is already reading.
- The storefront's own service worker (`public/sw.js`) keeps working, because
  the app loads the real origin over https.
- Nothing is cached in the app layer, so no stale price or stock can authorise a
  purchase. Totals are recomputed server-side at checkout regardless.
- The WebView's cookie jar and cache are excluded from cloud backup and
  device-to-device transfer: a restored session cookie is a restored login, on
  hardware the account holder may no longer own.

## Security

| | |
|---|---|
| Cleartext | refused in every build type, via `networkSecurityConfig` and `usesCleartextTraffic="false"` |
| Secrets in the binary | none. No payment, database or OAuth secret is in the APK; the app reaches them only through the storefront's authenticated endpoints |
| Session | the server's existing `HttpOnly` cookie, held by the WebView. No native token store, so there is nothing new to leak |
| Navigation | `allowNavigation` admits one host. Everything else leaves for a Custom Tab, so no third-party page ever runs in the WebView that holds the session |
| `@JavascriptInterface` | two methods, `share` and `reload`, neither of which reads anything. Reachable only from our own origin, by the rule above. Kept through R8 explicitly, or release builds would lose `navigator.share` while debug kept it |
| Deep links | the host is discarded, never trusted. `DeepLinksTest` covers the foreign-host, protocol-relative and backslash cases |
| Release build | `debuggable false`, WebView debugging off, R8 and resource shrinking on |
| Permissions | `INTERNET`, `ACCESS_NETWORK_STATE`, `POST_NOTIFICATIONS`, plus `WAKE_LOCK` and `c2dm.RECEIVE` merged in by Firebase. No location, contacts, camera, microphone or storage |

## Release checklist

1. `MOBILE_APP_ORIGIN` is the final public origin, and `APP_URL` /
   `NEXT_PUBLIC_APP_URL` on both deployments match it
   (`docs/DEPLOYMENT-SPLIT.md`).
2. `npm run android:test` and `npm run android:lint` pass.
3. `ANDROID_VERSION_CODE` is higher than the last upload.
4. Release signed with the real keystore; `npm run android:release` reports a
   signed APK and an AAB.
5. `/.well-known/assetlinks.json` is live with the Play signing fingerprint, and
   `adb shell pm verify-app-links --re-verify com.uniquekitchen.app` reports
   `verified`.
6. Install the release build and walk one real purchase end to end: browse →
   product → cart → checkout → pay → return → order visible in the account.
   Confirm the order is marked paid by the **webhook**, not by the return page.
7. Confirm back navigation from a product page returns to the listing, and from
   the home screen leaves the app.
8. Airplane mode: the offline screen appears and retry recovers.
9. Sign out from the account menu, then confirm an order URL demands sign-in.

## Known limitations

- **Push notifications do not work yet.** The device half is complete; the
  Firebase project and the registration endpoint are not. Nothing in the app
  claims otherwise.
- **Device registration is a seam, not an implementation.** Specified above.
- **App Links are unverified** until `assetlinks.json` is published with a real
  signing fingerprint, so the payment return currently lands in the browser.
- **No release artifact is signed in this repository.** No keystore exists here
  and none should.
- **The appId `com.uniquekitchen.app` is final once published.** Change it
  before the first Play upload if the business owns a different domain; after
  that it cannot be changed.
- **This is a WebView app.** Native-feeling list scrolling and shared-element
  transitions are not available, and the app's performance is the web app's
  performance on mobile.
- **Capacitor plugin JS is unavailable to the page.** The hosted bundle does not
  include `@capacitor/core`, which is why the native work is in `MainActivity`
  rather than plugin calls. If the storefront ever bundles it, the plugin APIs
  become available with no change here.
- **No instrumented (device) tests.** `DeepLinksTest` runs on the JVM; the
  WebView behaviours were verified by reading and by build-time checks, not on
  a handset, because this environment has no emulator or device.
