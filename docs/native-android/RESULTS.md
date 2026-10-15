# Unique — native Android app: results

**What was run, what passed, and what could not be run here.** Written
2026-10-14 against branch `feat/native-android-app`.

The rule this file follows: a thing is recorded as passing only if it was
executed in this environment and its output was read. Everything else is
recorded as not-run, with the missing prerequisite named.

---

## 1. Where the work resumed from

The previous session stopped mid-Phase-0 with a working build and a placeholder
screen. Verified against the tree rather than taken from the notes:

| Module | State on arrival |
|---|---|
| `:app` | `MainActivity` calling `Spike()`, a composable rendering the text "spike". No `Application` class, so **no Hilt graph existed at all**. Launcher icons and the manifest present. |
| `:core:common` | `Money`, `UkResult`/`UkError` — complete, with tests. |
| `:core:model` | `Catalogue.kt` only. No cart, order, checkout, payment, account or config types. |
| `:core:designsystem` | Theme, type scale, dimensions, and six components. Fonts converted to TTF. Contrast test present. |
| `:core:network` | `UkApi` (28 routes), DTOs, `ApiCall`, `NetworkModule`, `PersistentCookieJar` — complete. **`Mappers.kt` was referenced in comments and did not exist**, so nothing could turn a DTO into a domain object. |
| `:core:database` | `build.gradle.kts` only. No sources. |
| `:core:data` | `build.gradle.kts` only. **No repositories**, so there was no seam between the network and anything else. |
| `:core:testing` | `build.gradle.kts` only. No fixtures. |
| `:feature:*` | **Did not exist** — not as directories and not in `settings.gradle.kts`. |

A baseline `./gradlew :app:assembleDebug` was run **before any edit** and
succeeded, so the stopping point was "compiles, but the entry point is a
placeholder" rather than "broken build". The reported `SpikeRoot()` resolution
failure was from an earlier state and did not reproduce.

The server side was already complete: **25 route files** under
`src/app/api/mobile/v1` (plus `/api/mobile/devices` outside the versioned
namespace), with `src/server/mobile-api.ts` holding the serialisers. **No
server behaviour was changed by this work.**

---

## 2. Tests executed

```bash
cd app-android
export ANDROID_HOME=/opt/android-sdk
./gradlew testDebugUnitTest --max-workers=2
```

**Result: BUILD SUCCESSFUL. 173 tests, 0 failures, 0 skipped, 14.4 s.**

| Module | Tests | Covers |
|---|---:|---|
| `:app` | 19 | Deep-link normalisation and destination resolution, including the crafted-link cases. Route encoding. |
| `:core:common` | 8 | Kobo formatting, the pinned `en-NG` locale, discount arithmetic. (Pre-existing.) |
| `:core:data` | 39 | Cart non-optimism, free-delivery shortfall, unavailable lines, browse-cache fallback and its refusals, idempotency, order privacy, NIN handling, bank-transfer passthrough. |
| `:core:designsystem` | 8 | WCAG contrast arithmetic over both palettes. (Pre-existing.) |
| `:core:model` | 22 | Payment/fulfilment state machines against `src/lib/order-state.ts`, availability, the fallback config, delivery honesty. |
| `:core:network` | 42 | DTO→domain mapping, HTTP error mapping via MockWebServer, cookie-jar persistence and scope (Robolectric). |
| `:feature:cart` | 6 | Quantity refusals, per-line busy state, double-tap suppression. |
| `:feature:checkout` | 8 | Idempotency key stability, field errors, blocked checkout, re-quote triggers. |
| `:feature:home` | 10 | Loading/ready/empty/failed/stale, quick-add refusal wording. |
| `:feature:orders` | 11 | Payment return → verifying (never paid), poll failure ≠ payment failure, order privacy. |

The reports are at `<module>/build/reports/tests/testDebugUnitTest/index.html`.

### Six defects these tests found and fixed

All six were in code written before this session or in the new code, and each
was found by a test rather than by reading:

1. **`TrackingDto` did not match the wire.** The DTO expected
   `{steps:[{state,label,reached}], currentIndex, terminal}`. The server sends
   `{steps:[{state,label,done,current}], offLadder}` — `trackingProgress` in
   `src/lib/order-state.ts` has never sent the other shape. Every step parsed
   as not-reached, so **the delivery timeline rendered blank on a shipped
   order**. Fixed by matching the wire; regression test in `MappersTest`.

2. **A refusal with no message rendered blank.** `ApiErrorBody.message`
   defaults to `""`, so `envelope?.message ?: fallback` never fired the
   fallback: a `{"error":{"code":"CONFLICT"}}` produced an error state with a
   heading and no sentence. Fixed to treat blank as absent.

3. **Sign-out was not durable.** `PersistentCookieJar.clear()` emptied the
   in-memory cache and queued the disk write on a background scope. A process
   death in that window meant the next launch read the session cookie back off
   disk — a customer who signed out and handed the phone on would be signed in
   again. `clear()` now blocks until the write lands; ordinary saves stay
   fire-and-forget, which is correct for them.

4. **Category order could tie.** The browse cache stored `dto.position` with a
   fallback for "absent", but the field defaults to `0`, so a genuine
   first-position `0` and a missing value were the same number. Two rows tied
   and `ORDER BY position` chose arbitrarily. Now stores the response's own
   index, which is unambiguous because `listCategories` already sorts.

5. **Double-tap guards did not guard.** Every busy flag was set *inside*
   `viewModelScope.launch`, which does not run its body before returning — so
   two taps arriving before the first dispatch both passed the check. Worst
   case was "Pay now", where it would open two payment attempts with the
   provider. All six ViewModels now claim the flag synchronously.

6. **A detected payment failure was immediately overwritten.** `verifyPayment`
   set `Failed` with the provider's reason, then called `refresh()`, which
   re-seeded the panel from the order and mapped a FAILED order back to `Idle`.
   The customer saw a plain "Pay now" panel instead of being told the card was
   declined. `refresh` now takes `seedPayment`, so there is one writer per path.

---

## 3. Builds executed

| Command | Result |
|---|---|
| `./gradlew :app:assembleDebug` | **Succeeded.** |
| `./gradlew testDebugUnitTest --max-workers=2` | **Succeeded**, 173/173. |
| `./gradlew :app:lintDebug --max-workers=2` | **Succeeded**, 0 errors / 8 warnings — §5. |
| `./gradlew :app:assembleRelease` | **Succeeded** in 8m 20s with R8 and resource shrinking — §6. |

Both builds resolved against `google()` **with no mirror**: the egress
restriction `BUILDING.md` documented has lifted, re-measured at 0.31 s for the
5.1 MB `material3-android` AAR. `-PukGoogleMirror` was not used for anything in
this session, which is the better outcome — a third-party Maven mirror is bytes
nobody verified.

### Debug artifact

```
app-android/app/build/outputs/apk/debug/app-debug.apk
```

Verified with `aapt dump badging` on the artifact produced by the final build,
not on an earlier one:

| Property | Value |
|---|---|
| Package | `com.uniquekitchen.app.debug` |
| Label | `Unique` |
| versionCode / versionName | `2` / `2.0.0-debug` |
| minSdk / targetSdk / compileSdk | 26 / 36 / 36 |
| Size | 23,792,656 bytes |
| SHA-256 | `d3140700c71e9436c2cc6d639ca6e5beebbb2078ebcfba650cd4c65a930abe63` |
| Permissions | `INTERNET`, `ACCESS_NETWORK_STATE`, `POST_NOTIFICATIONS` |
| Signing | debug keystore — **not shippable**, by design |

`strings` over the dex confirms **zero occurrences of `Spike`** and the
presence of `HomeScreenKt`, `ProductScreenKt`, `CheckoutScreenKt`,
`UkNavGraphKt` and `UniqueApplication`. Both artifacts above were rebuilt after
the last source edit and re-inspected; the checksums are of those builds.

### Release artifact

```
app-android/app/build/outputs/apk/release/app-release-unsigned.apk
```

| Property | Value |
|---|---|
| Package | `com.uniquekitchen.app` — **no `.debug` suffix**, so it is the production id |
| versionCode / versionName | `2` / `2.0.0` |
| Size | **3,569,853 bytes (3.4 MB)**, down from 23.6 MB unminified |
| `android:debuggable` | **absent** |
| Signature | **none.** No keystore in this environment, and `signingConfig` is null without one rather than falling back to the debug key |
| SHA-256 | `d32738382f262777b469a005c4d51feca9401aa9eb6f99dd746c336e4fc69a20` |

R8 produced `app/build/outputs/mapping/release/mapping.txt` (46 MB), which must
be archived with any build that is ever distributed — without it a release
crash report is a list of `a.a.a(Unknown Source)`.

**The rules were verified against the artifact, not assumed.** This is the
check that matters, because a missing serialization rule produces an app that
builds, passes every unit test, and then fails on its first API response:

| Checked in the release dex | Result |
|---|---|
| `kotlinx.serialization` `$$serializer` classes | **64 present**, including `CartDto$$serializer`, `AddressDto$$serializer`, `CheckoutSummaryDto$$serializer` |
| Retrofit route annotations | **present** — `api/mobile/v1/cart/items/{itemId}` and the rest are still string constants in the dex |
| `Hilt_UniqueApplication` | **present** |

`UkApi`'s own class name does *not* appear, which is correct: the rule is
`-keep,allowobfuscation`, so its members and annotations survive while the name
is renamed. The surviving route strings are the proof the annotations did.

**Not verified:** the release APK has not been **run**. R8 keeping a class is
necessary, not sufficient — a rule that is subtly wrong about a *reflective
lookup path* rather than a class would still only show up at runtime. That
needs a device, which §4 records as unavailable.

---

## 4. Not run here, and why

Honestly not-run. None of these is reported as passing.

| What | Missing prerequisite | Residual risk |
|---|---|---|
| `connectedDebugAndroidTest` | No emulator package in `/opt/android-sdk`, no `adb` device. | Compose UI behaviour is asserted only through ViewModel state and semantics written into the components, not through a rendered hierarchy. Gesture handling (pinch-zoom, pager fling, sheet drag) is **unverified on a real surface**. |
| Maestro flows | No `maestro` binary in the image. | End-to-end add-to-cart → checkout → payment-return has not been walked. |
| Accessibility Scanner | Device-only tool. | Contrast is covered arithmetically (8 tests) and touch targets are 48dp by construction in `UkSpacing.minTouchTarget`, but focus order and TalkBack reading order on a real device are **unverified**. |
| Roborazzi screenshot goldens | The Roborazzi **Gradle plugin is not applied** — only its test artifacts are in the version catalogue, so there is no `recordRoborazziDebug` task and no goldens exist. | No visual regression safety net. Wiring it is a self-contained change: apply the plugin in `:core:designsystem`, record, commit the goldens. |
| `detekt` | Declared in `gradle/libs.versions.toml` and **applied in no build script**, so `./gradlew detekt` is not a task that exists. `BUILDING.md` previously implied it ran; that claim has been corrected. | Static analysis is Android Lint only. |
| Cold-start and memory measurement | No device. | The 1.4 MB launcher PNG (§5) is the one size issue identified by inspection; startup time is **unmeasured**. |
| Live mobile-API verification | `tools/verify-mobile-api.sh` needs a dev server and a seeded Postgres. Neither `DATABASE_URL` nor a running server was available in this session. | The Kotlin client is verified against the **contract as read from the route handlers and `src/server/mobile-api.ts`**, and against MockWebServer, not against live responses. The tracking-shape defect (§2.1) is exactly the class of bug this would catch, which argues for running it before release. |
| Push notifications | No sender exists server-side at all — see `BACKEND_GAP.md` §2. | The app requests `POST_NOTIFICATIONS` only after sign-in and promises nothing in the UI. Nothing to verify yet. |
| App Links verification | Needs `assetlinks.json` published with the **release** certificate's SHA-256, which requires the production keystore. | Until published, `https://<host>/…` links open in the browser instead of the app, silently. The payment return then lands in the browser rather than the app — the order screen still reports the truth when reopened, but the hand-back is not seamless. |

---

## 5. Lint, and one size finding

```bash
./gradlew :app:lintDebug --max-workers=2
```

**Result: BUILD SUCCESSFUL in 3m 15s — 0 errors, 8 warnings.** It runs with
`abortOnError = true` and `disable = [GradleDependency, OldTargetApi]`, both
configured before this session, so zero errors is a gate and not a courtesy.
Report: `app/build/reports/lint-results-debug.html`.

The eight warnings, and what was done about each:

| Issue | Count | Action |
|---|---|---|
| `UseKtx` — `Uri.parse` where `String.toUri` exists | 1 | **Fixed.** It was new code in `MainActivity.openPaymentPage`. |
| `AndroidGradlePluginVersion` — AGP 9.4.1 and Gradle 8.14.6 available | 3 | **Not taken.** `libs.versions.toml` records why the line is pinned: Hilt 2.58+ requires AGP 9, so raising AGP means raising Hilt and Gradle together, which is its own change with its own test run. |
| `ObsoleteSdkInt` — `mipmap-anydpi-v26` is redundant at `minSdk 26` | 1 | **Not taken.** Correct, and a one-line folder rename, but it is part of the committed launcher-icon work this change was asked to leave alone. |
| `IconLauncherShape` — the launcher icon fills its whole square | 1 | **Not taken.** A consequence of `ic_launcher_art.png` being an opaque RGB PNG with no alpha. A design decision about the artwork, not an engineering one. |
| `MonochromeLauncherIcon` — no `<monochrome>` layer | 2 | **Not taken.** Themed icons on Android 13+ would need a monochrome drawable drawn to match the brand mark. Worth doing; needs a designer, not a build change. |

The four not-taken warnings are all pre-existing and all about the icon or the
toolchain. None is a correctness or security finding.

**Identified by measuring the release APK, not fixed, because it is existing
branding work — and it is bigger than it looks.**

`app/src/main/res/drawable-nodpi/ic_launcher_art.png` is a 1254×1254 RGB PNG
with **no alpha channel**, 1.46 MB on disk, used both as the adaptive icon's
foreground (inset 21dp) and as the legacy `mipmap-*` bitmap at every density.

An earlier draft of this file guessed that resource shrinking would take most
of it. It does not. Entry sizes in the two artifacts:

| | Debug APK | Release APK |
|---|---:|---:|
| Total | 23.6 MB | **3.4 MB** |
| `classes*.dex` | 40.3 MB (uncompressed, 11 dex files) | 3.8 MB (1 dex) |
| the launcher PNG | 1.46 MB | **1.14 MB** |
| **icon as a share of the APK** | ~6% | **~32%** |

So it is a *shipping* cost, not a debug one, and it is the single largest
non-code entry in the production artifact. Once R8 has done its work the icon is
a third of what customers download.

Re-exporting it — palette-reduced PNG, WebP, or a vector for the adaptive
foreground with a small raster only for the legacy densities — would plausibly
take the release APK under 2.5 MB. It was left alone deliberately: the brief
for this work was explicit that the existing launcher icon and branding are
preserved, and re-cutting the artwork is a design decision. It is recorded here
with a number so that decision can be made on evidence.

---

## 6. Release readiness

### The release build now runs. It could not before.

`./gradlew :app:assembleRelease` **succeeded in 8m 20s**, with
`isMinifyEnabled = true` and `isShrinkResources = true` as already configured.
It needs the machine to itself — see `BUILDING.md` §2, which records why, and
the one-line override that makes it fit.

### Fixed: the release build could not run at all

`app/build.gradle.kts` has always named `proguard-rules.pro`, and **the file did
not exist** — so `assembleRelease` failed before R8 started. It is now written,
with a rule per genuine need and a comment saying what breaks without it. The
non-obvious ones:

- kotlinx.serialization's generated `$$serializer` classes are found
  reflectively. Without keeping them the DTOs compile, pass every unit test
  (tests are not minified) and then fail on the **first API response** in a
  release build.
- Retrofit reads each method's generic return type at runtime, so `Signature`
  has to be kept or `Response<CartResponse>` erases to `Response`.
- There is deliberately **no** `-keep class androidx.compose.**`: that one line
  is the usual reason a "minified" Compose app is no smaller than its debug
  build. The measurement says it was the right call — **23.6 MB debug to 3.4 MB
  release**, a 6.6× reduction, almost all of it dex: 40.3 MB of `classes.dex`
  became 3.8 MB.
- `Log.v` and `Log.d` are stripped with `-assumenosideeffects`. The app logs no
  credentials by design — no logging interceptor is wired into OkHttp, and
  nothing logs a cookie, a password or a NIN — and this makes a carelessly
  added debug statement unable to reach a shipped build.

### Signing

`signingConfigs.release` reads `ANDROID_KEYSTORE_PATH`, `…_PASSWORD`,
`ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD` from the environment, and the
release build type uses it **only when the path is set** — otherwise
`signingConfig` is null and the build produces an unsigned artifact rather than
silently falling back to the debug key. That behaviour predates this session
and is correct; it is restated because it is the single most consequential line
in the Gradle files. A debug-signed release installs, looks finished, and can
never be updated on Play.

No keystore was present in this environment, so **no signed release artifact
was produced**. No keystore, password or key was created, committed or logged.

### Before a production release

1. Publish `assetlinks.json` with the release certificate's SHA-256, or App
   Links fail silently and the payment hand-back opens a browser.
2. Run `tools/verify-mobile-api.sh` against a seeded database (§4).
3. Configure at least one delivery zone. The app's "delivery confirmed at
   checkout" path is honest but no customer ever sees a quoted fee —
   `BACKEND_GAP.md` §5 records this as a launch blocker for the website too.
4. Decide the push-notification policy, or leave the feature off — the device
   half is ready and nothing sends (`BACKEND_GAP.md` §2).
5. Run the Maestro flows and the instrumentation tests on real hardware.

---

## 7. Security review of this change

Reviewed deliberately, because the app holds a session cookie and hands money
to a third party.

- **The origin is a build constant, validated to be `https://`** at
  configuration time in `:core:network`. There is no setting and no debug
  override. A build pointed at a developer's laptop over http is a wiretap on
  every customer's session, so the build refuses rather than defaults.
- **Cleartext is impossible**, twice: `usesCleartextTraffic="false"` in the
  manifest and a `network-security-config` with
  `cleartextTrafficPermitted="false"`. The config trusts **system CAs only**,
  so a user-installed root — a debugging proxy, or something less friendly —
  cannot read this app's traffic.
- **Nothing is backed up.** `allowBackup="false"` plus data-extraction rules
  excluding every domain, for both cloud backup and device transfer. A restored
  cookie is a restored login, and a restored `uk_orders` grant is access to
  somebody's address, on hardware they may no longer own.
- **The deep-link host is discarded**, carried over from the Capacitor build's
  `DeepLinks.java` with the same tests. A link may say where in the shop to go,
  never which shop.
- **A payment return cannot assert payment.** `fromPaymentReturn` makes the
  order screen *poll*; only `settled` from `GET /orders/{n}/payment` — the
  server having asked the provider or received a verified webhook — is read as
  paid. Two tests assert this directly, including the case where the return
  fires and the poll comes back unsettled.
- **The provider page opens in a Custom Tab**, never a WebView this app owns,
  and the URL is re-checked for an `https` scheme on this side even though
  `paymentRedirectTarget` already validated it server-side.
- **The NIN is not kept.** It lives in the payment sheet's composable state
  while the sheet is open and is sent straight through. It is not logged, not
  stored, not written to saved state, and the ViewModel never holds it.
- **No price, total or state is ever sent.** Asserted as a test over
  `PlaceOrderRequest`'s declared fields, so adding one would fail the build
  rather than be noticed in review.
- **Order access is re-checked server-side on every read** and the app caches
  no order. A wrong order number and somebody else's answer identically; the
  app repeats that indistinguishable answer rather than guessing which it was.
- **`soldCount` and `dealEndsAt` cannot be rendered**: the first is never sent,
  the second is dropped in the mapper. The domain types have no field for
  either, which is a stronger guarantee than a code-review rule.

No secrets, keystores or credentials were added to the repository. `.gitignore`
was not loosened.

---

## 8. The storefront origin the APK talks to

Changed 2026-10-15 at the owner's direction, and it matches what the project's
own `.env.android.example` already said — "set it to the public origin, which is
the Vercel domain once that is final ... not the VPS hostname behind it".

| | Before | After |
|---|---|---|
| Default origin | `https://vmi3483659.contaboserver.net` | **`https://uniquekitchen-six.vercel.app`** |
| Declared in | the same literal in two module scripts | `app-android/gradle.properties`, once |

Both `:core:network` (which bakes it into `BuildConfig.STOREFRONT_ORIGIN`) and
`:app` (which derives the App Links host from it) now read
`MOBILE_APP_ORIGIN` from the environment, falling back to the
`uk.storefrontOrigin` Gradle property. Holding the literal in both scripts was
two things that had to change together and would not have failed loudly if only
one did — the failure mode being an app that talks to one host and verifies
App Links for another.

The https assertion is unchanged and still runs at configuration time.

### What the application id is, and is not

`applicationId` remains **`com.uniquekitchen.app`** (debug:
`com.uniquekitchen.app.debug`). It was deliberately not changed. A package id
is a reverse-DNS *naming convention*, not a claim on a domain and not a network
address: nothing in the app resolves it, no server checks it, and owning
`uniquekitchen.app` is not a prerequisite for using it. What it *is* is
permanent — Play identifies the listing by it forever, and an app published
under one id can never be updated under another.

The thing that actually pointed at a host nobody controls was the origin above,
and that is what was fixed.

### Status of that deployment, measured 2026-10-15

The APK is correctly wired. **The backend it points at is not currently
serving its API.**

| Probe | Result |
|---|---|
| `GET /` | 200, renders the catalogue with real prices |
| `GET /shop`, `/sitemap.xml` | 200 |
| `GET /api/mobile/v1/config` | **502**, `content-length: 0` |
| `GET /api/mobile/v1/home`, `/categories`, `/products`, `/cart`, `/delivery/zones` | **502** |
| `GET /api/health` | **502** |

Every route handler fails; every page works. Three things narrow it down:

1. **It is not a missing route.** A route absent from the deployment would be
   404. These are 502, so the mobile API code is deployed.
2. **It is not the database.** `/api/mobile/v1/config` performs no query — it
   reads environment variables and calls `isDatabaseConfigured()`, which is
   itself only an env check. It still 502s.
3. **It is not the handler body.** `/api/health` wraps everything in
   `try/catch` and returns 503 on any failure. A 502 with an empty body means
   the function never returned a response at all, so the failure is at **module
   load**, before the handler runs.

The pages work because they are prerendered — they are static HTML and invoke
no function.

What that leaves, most likely first:

- **`pg` (or `pdfkit`) missing from the deployed function bundle.**
  `next.config.ts` sets `serverExternalPackages: ['pg', 'pdfkit']`, so Next does
  not bundle them and they must be present in the function's `node_modules`.
  `src/lib/db.ts` imports `pg` at the top level and calls
  `types.setTypeParser(...)` at module scope, so a failed `pg` import takes down
  every route that touches the database layer — which is all of them. Both are
  correctly declared in `dependencies`, so this would be a tracing or install
  problem on the deployment, not a manifest error.
- A module-scope throw elsewhere in the shared import graph.
- A Node version mismatch against `engines: { node: ">=20.9.0" }`.

**This was not diagnosed further because it cannot be from here**: reading
Vercel build and function logs, inspecting that project's environment
variables, and redeploying all need credentials this environment does not have.
The Vercel function log for one 502 — `x-vercel-id: fra1::7snkj-1792063937404-00c819b0dd19`
is one of them — would name the throwing module in a line.

**The app behaves correctly against this.** Every screen renders its honest
failure state and offers a retry; nothing crashes and nothing invents data.
When `/api/mobile/v1/config` returns 200 the app works with no change and no
rebuild, because the origin is the only thing it needed to be told.

---

## 9. The `/api/*` 502s: root cause and fix

Diagnosed and fixed 2026-10-15. §8 recorded the symptom and ranked `pg` missing
from the function bundle as the most likely cause. **That was wrong**, and so
was the "module load failure" reading of it. Both are kept here because the
reasoning that disproved them is the useful part.

### The chain

```
Vercel  →  rewrite /api/*  →  https://vmi3483659.contaboserver.net/api/*
        →  Caddy :443      →  127.0.0.1:3401  →  nothing listening  →  502
```

`next.config.ts` rewrites every `/api/:path*` to `${BACKEND_ORIGIN}/api/:path*`
in `beforeFiles`. That is deliberate and documented in `docs/DEPLOYMENT-SPLIT.md`:
the same checkout is deployed twice, Vercel owning the frontend and the VPS
owning the data plane. Setting `BACKEND_ORIGIN` is what tells a deployment it is
the frontend kind.

The backend host resolves to the VPS, and on it
`systemctl status uniquekitchen` said:

```
Active: activating (auto-restart) (Result: exit-code)
Scheduled restart job, restart counter is at 16486.
Error: ENOENT: no such file or directory, open
  '/root/unique/uniquekitchen-merged/.next-prod-next/server/preview-props.json'
```

Two compounding faults:

1. **A systemd drop-in override** at
   `/etc/systemd/system/uniquekitchen.service.d/override.conf` forced
   `NEXT_DIST_DIR=.next-prod-next`, while the unit and the runbook both use
   `.next-prod`. And **no** dist directory on disk contained
   `server/preview-props.json` — every build predated the installed Next 16.4.0,
   so `next start` aborted at boot against all four of them. The override was an
   undocumented staging artifact that outlived a framework upgrade.

2. **The checkout was 11 commits behind `main` and contained no
   `/api/mobile/v1/*` routes at all.** Fixing only the crash would have left the
   backend answering 404 to every endpoint the Android app calls.

### How the `pg` hypothesis was disproven

Three observations, none of which needed Vercel logs:

- **Dynamic, database-backed pages returned 200.** `/cart`,
  `/p/9l-electric-oven` and `/c/appliances` are all `force-dynamic`, all query
  Postgres, and all answered 200 with `x-vercel-cache: MISS`. So functions ran,
  `pg` loaded and the database was reachable. If `pg` were missing from the
  bundle those pages would fail too — they share the same `node_modules` and the
  same tracing.
- **A non-existent API path also 502'd.** `/api/this-route-does-not-exist`
  returned 502, not 404. A failure that does not depend on the route existing is
  not in a route handler.
- **`x-vercel-id` had one hop, not two.** The 502s carried `fra1::<id>` while
  pages carried `fra1::fra1::<id>`. Vercel never invoked its own function: it
  proxied outward and the upstream failed.

### The fix

No application code was changed. The repair was entirely deployment state:

| Step | Action |
|---|---|
| Stop the loop | `systemctl stop uniquekitchen` |
| Remove the anomaly | deleted the `.next-prod-next` drop-in (backed up to `/root/unique/override.conf.bak-*`) so the unit's own `.next-prod` applies |
| Update the data plane | fast-forwarded the checkout to `main` (`3bffb5e`), bringing in all 25 mobile API routes |
| Rebuild and restart | `./deploy/vps-backend-up.sh`, the documented idempotent runbook |

Migration risk was checked before running it, not after: 18 migration files on
disk, 18 on `main`, **18 already applied**, so `pnpm db:migrate` was a no-op and
reported `Schema is up to date (18 migrations)`.

### Verified after the fix

`backend healthy on 127.0.0.1:3401` → `{"ok":true,"service":"uniquekitchen"}`.

Through the real origin, `https://uniquekitchen-six.vercel.app`:

| Endpoint | Before | After | Body |
|---|---|---|---|
| `/api/health` | 502 | **200** | `{"ok":true,...}` |
| `/api/mobile/v1/config` | 502 | **200** | `apiVersion, media, commerce, payments, capabilities` |
| `/api/mobile/v1/categories` | 502 | **200** | `categories` |
| `/api/mobile/v1/home` | 502 | **200** | `departments, rails, freeDeliveryThresholdKobo` |
| `/api/mobile/v1/products` | 502 | **200** | `items, total, page, perPage, pageCount` |

`app-android/tools/verify-mobile-api.sh https://uniquekitchen-six.vercel.app`:
**29 passed, 0 failed** — including the refusals that matter, which a happy-path
smoke test misses: an unknown product is 409 from the cart and 404 from the
catalogue, a guest is 401 from the address book, the wishlist, reviews and the
orders list, and **somebody else's order is 404 rather than 403**.

Storefront and security headers checked for regression: `/`, `/shop`, `/cart`,
`/p/...`, `/c/...`, `/sitemap.xml` all 200, CSP nonce, HSTS, `X-Frame-Options`
and `X-Content-Type-Options` all still present.

### Two things found on the way, neither fixed here

- **The production checkout was on `fix/mobile-responsive-overflow` with 6
  commits that are not in `main`** — responsive and a11y fixes, a test and two
  chores. The branch ref is preserved at `6b625bf`. They are presentation-layer
  rather than data-plane, so `main` is the right thing for the backend to serve,
  but they are unmerged work that still needs a pull request.
- The three `uniquekitchen-*` task services were in `failed` state before this
  and their timers now run against a healthy backend.

### What the live contract confirms about the app

Checked against the real deployment rather than fixtures:

- `payments.provider` is `dlocal_go`, so `PaymentsConfig.offersMethodChoice` is
  false and the app shows **no payment-method chooser** — correct, because Go
  takes no method id.
- `capabilities.stockNotifications` is false, so the "Notify me" control is
  absent rather than inert (BACKEND_GAP §1).
- `commerce.states` has 37 entries, so the state picker populates.
- `delivery/zones` is `{"configured":false,"zones":[]}`, so "Delivery confirmed
  at checkout" is the live path, exactly as §6 predicted.
- `9L Electric Oven` is `inStock:false, availableQuantity:0,
  quickAddVariantId:null` — the sold-out path, with a disabled CTA and no
  notify affordance.
- `priceKobo` arrives as an **integer** (2700000 → ₦27,000) and `soldCount` is
  absent from the payload entirely.
