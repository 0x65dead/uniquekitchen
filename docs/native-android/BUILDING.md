# Building the app in this environment

Two things about this machine are worth writing down, because both look like
project faults and neither is one.

## 1. `google()` is unreachable for anything over about a megabyte

Gradle resolves dependencies over **HTTP/1.1**. This environment's egress drops
HTTP/1.1 to `dl.google.com` entirely, and drops responses larger than roughly
1 MB over HTTP/2 as well. The symptoms are confusing in two different ways:

| What Gradle says | What is actually happening |
|---|---|
| `could not resolve plugin artifact 'com.android.application:…:8.13.0'` | the POM request itself never completed |
| a build that sits on "Calculating task graph" for ten minutes | a 5 MB `.aar` is being requested and no bytes are arriving |

Measured here: `core-ktx-1.17.0.aar` (172 KB) downloads in 0.1 s;
`material3-android-1.4.0.aar` (5.1 MB) returns **zero bytes** and times out,
while a `HEAD` on the same URL answers `200` with the correct
`content-length`. A `Range` request for the first megabyte also returns
nothing, so it is not a resumable-download problem. Maven Central is fine at
any size — only Google's host is affected.

So pass a mirror of Google's Maven repository:

```bash
./gradlew -PukGoogleMirror=https://mirrors.tencent.com/nexus/repository/maven-public assembleDebug
# or UK_GOOGLE_MIRROR=… in the environment
```

`settings.gradle.kts` consults that property and, when it is set, uses it
**instead of** `google()` rather than before it — a fall-through to a host that
will not answer costs a five-minute socket timeout per artifact. With nothing
set the build resolves against `google()` exactly as an ordinary clone does, so
this is a local workaround and not a change to how the project builds.

Mirrors verified reachable from here over HTTP/1.1, fetching the 5.1 MB
material3 AAR:

| Mirror | Time |
|---|---|
| `https://mirrors.tencent.com/nexus/repository/maven-public` | 0.33 s |
| `https://maven.aliyun.com/repository/google` | 0.34 s |
| `https://repo.huaweicloud.com/repository/maven` | 1.4 s |

**This is a convenience, not a supply-chain decision.** A third-party mirror is
trusted to return the same bytes Google would, and Gradle verifies no
signatures by default. Do not use `ukGoogleMirror` for a release build or in
CI; if mirrors are ever needed there, enable Gradle dependency verification
(`gradle/verification-metadata.xml`) first so the bytes are pinned.

## 2. There is no emulator and no device

`/opt/android-sdk` has platforms 35 and 36 and build-tools 35/36, but no
`emulator` package, no `adb` device and no `maestro` binary. So:

- `./gradlew test` and the Roborazzi screenshot tests run (both JVM).
- `connectedDebugAndroidTest`, the Maestro flows and Accessibility Scanner
  cannot run here. They are written and committed; `RESULTS.md` records them as
  not-run rather than as passing.

## Prerequisites

JDK 21 (what is installed; the modules target 17 bytecode without demanding a
JDK 17 toolchain) and `ANDROID_HOME` or `app-android/local.properties` pointing
at the SDK.

```bash
cd app-android
./gradlew -PukGoogleMirror=https://mirrors.tencent.com/nexus/repository/maven-public \
    test lint assembleDebug
```

## Verifying the mobile API

The Kotlin client is only as correct as the contract it parses, so the API has
its own loop. With a dev server up (`npx next dev -p 3177` from the repository
root):

```bash
app-android/tools/verify-mobile-api.sh http://127.0.0.1:3177
```

It asserts status codes including the refusals — an unknown product is 409 from
the cart and 404 from the catalogue, a guest is 401 from the address book, and
somebody else's order is 404 rather than 403.
