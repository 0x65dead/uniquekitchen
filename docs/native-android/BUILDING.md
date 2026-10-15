# Building the app in this environment

Two things about this machine were worth writing down, because both look like
project faults and neither is one. **The first no longer applies** — see the
measurement at the top of §1.

## 1. `google()` was unreachable for anything over about a megabyte

> **Re-measured 2026-10-14: this restriction is gone.** The 5.1 MB
> `material3-android-1.4.0.aar` now downloads from `dl.google.com` over
> HTTP/1.1 in **0.31 s**, and `androidx/activity/activity/1.8.2/activity-1.8.2.pom`
> in 0.10 s. The whole app — fourteen modules, a cold `assembleDebug` — resolves
> against `google()` directly with no mirror.
>
> So `-PukGoogleMirror=…` is **not needed here any more**, and not being needed
> is the better outcome: a third-party mirror is trusted to return the same
> bytes Google would, and Gradle verifies no signatures by default. The property
> is left in `settings.gradle.kts` because it costs nothing when unset and the
> next environment may need it. Everything below is kept as the record of what
> was measured when it did apply.

### What was measured then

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
`emulator` package, no `adb` device and no `maestro` binary. Confirmed again on
2026-10-14. So:

- `./gradlew testDebugUnitTest` runs (JVM, including the Robolectric tests).
- `connectedDebugAndroidTest`, Maestro flows and Accessibility Scanner cannot
  run here. `RESULTS.md` records them as not-run rather than as passing.

### Run the unit tests as `testDebugUnitTest`, not `test`

`./gradlew test` builds **both** the debug and release unit-test variants of
every module. On this machine — 4 cores, 7.8 GB, a 3 GB Gradle heap and
`org.gradle.parallel=true` — that reliably kills the daemon:

```
Gradle build daemon disappeared unexpectedly (it may have been killed or may have crashed)
```

There is no release-only test source anywhere in the project, so the release
variant compiles the same sources for no extra coverage. Use:

```bash
./gradlew testDebugUnitTest --max-workers=2
```

`--max-workers=2` is not superstition either: four concurrent Kotlin/KSP
workers plus the daemon exceeds the available memory once the feature modules
are in the graph.

### The release build needs the memory to itself

`gradle.properties` asks for a 3 GB Gradle heap. Add the Kotlin daemon's own
heap and R8's, and `:app:assembleDebug :app:assembleRelease` in one invocation
kills the daemon the same way `test` does. There is no swap on this machine, so
there is nothing to absorb the overshoot.

Build the release variant on its own, and give R8 room:

```bash
./gradlew :app:assembleRelease \
  --max-workers=1 \
  -Dorg.gradle.jvmargs="-Xmx2g -XX:MaxMetaspaceSize=768m" \
  -Pkotlin.daemon.jvmargs="-Xmx1g"
```

Those overrides are deliberately **command-line only**. `gradle.properties` is
committed and describes the project; these numbers describe this box, and
baking them in would slow every other machine's build down to suit a VPS. A
stale Kotlin compile daemon from a previous run is worth checking for first —
one was holding 2.8 GB here:

```bash
ps -eo pid,rss,comm --sort=-rss | head
```

## Prerequisites

JDK 21 (what is installed; the modules target 17 bytecode without demanding a
JDK 17 toolchain) and `ANDROID_HOME` or `app-android/local.properties` pointing
at the SDK.

```bash
cd app-android
export ANDROID_HOME=/opt/android-sdk
./gradlew testDebugUnitTest lint assembleDebug --max-workers=2
```

`ANDROID_HOME` is not set in this image's shell profile and there is no
`local.properties`, so it has to be exported (or a `local.properties` written)
before any Gradle invocation.

Add `-PukGoogleMirror=https://mirrors.tencent.com/nexus/repository/maven-public`
only in an environment where §1 still applies.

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
