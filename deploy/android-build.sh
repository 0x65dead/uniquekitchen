#!/usr/bin/env bash
#
# Build the Android app.
#
# One entry point for every build, because the three things that make an
# Android build reproducible — the JDK, the SDK and the origin the APK talks to
# — are environment, and a build that picks them up implicitly is a build that
# works on one machine.
#
# Usage:
#   deploy/android-build.sh debug            # installable APK, no signing needed
#   deploy/android-build.sh release          # APK + AAB, signed if keys are present
#   deploy/android-build.sh test             # JVM unit tests
#   deploy/android-build.sh lint             # Android lint
#   deploy/android-build.sh sync             # copy web shell + plugin config only
#
# Environment:
#   MOBILE_APP_ORIGIN         https origin of the storefront. Required to be
#                             https; defaults to the current production origin.
#   ANDROID_KEYSTORE_PATH     release signing; unset means an unsigned release.
#   ANDROID_KEYSTORE_PASSWORD
#   ANDROID_KEY_ALIAS
#   ANDROID_KEY_PASSWORD
#   ANDROID_VERSION_CODE      defaults to 1; must increase for every Play upload
#   ANDROID_VERSION_NAME      defaults to 1.0.0
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TASK="${1:-debug}"
cd "$ROOT"

say() { printf '\n\033[1m==> %s\033[0m\n' "$1"; }
die() { printf '\n\033[31m%s\033[0m\n' "$1" >&2; exit 1; }

# ---------------------------------------------------------------- toolchain --

if [ -z "${JAVA_HOME:-}" ]; then
  for candidate in /usr/lib/jvm/java-21-openjdk-amd64 /usr/lib/jvm/java-17-openjdk-amd64; do
    [ -x "$candidate/bin/javac" ] && { export JAVA_HOME="$candidate"; break; }
  done
fi
[ -n "${JAVA_HOME:-}" ] || die "No JDK found. Install one (JDK 17 or 21) and set JAVA_HOME.
  Debian/Ubuntu: apt-get install -y openjdk-21-jdk-headless"

export ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
[ -d "$ANDROID_HOME/platforms" ] || die "No Android SDK at $ANDROID_HOME.
  Set ANDROID_HOME, or install the command-line tools:
    curl -sLO https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip
    mkdir -p \$ANDROID_HOME/cmdline-tools && unzip -q commandlinetools-*.zip -d /tmp/clt
    mv /tmp/clt/cmdline-tools \$ANDROID_HOME/cmdline-tools/latest
    yes | \$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager --licenses
    \$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager 'platform-tools' 'platforms;android-36' 'build-tools;36.0.0'"
export ANDROID_SDK_ROOT="$ANDROID_HOME"

# Gradle reads the SDK location from here, and it is gitignored because it is a
# path on one machine.
printf 'sdk.dir=%s\n' "$ANDROID_HOME" > android/local.properties

# Left unset by default so the Gradle build uses `uk.storefrontOrigin` from
# app-android/gradle.properties, which is the single committed default. Export
# MOBILE_APP_ORIGIN before running this to point a build somewhere else.
export MOBILE_APP_ORIGIN="${MOBILE_APP_ORIGIN:-https://uniquekitchen-six.vercel.app}"
case "$MOBILE_APP_ORIGIN" in
  https://*) ;;
  *) die "MOBILE_APP_ORIGIN must be an https:// origin, got: $MOBILE_APP_ORIGIN" ;;
esac

say "Toolchain"
printf '  JDK     %s\n' "$("$JAVA_HOME/bin/java" -version 2>&1 | head -1)"
printf '  SDK     %s\n' "$ANDROID_HOME"
printf '  origin  %s\n' "$MOBILE_APP_ORIGIN"

# ---------------------------------------------------------------- cap sync ---

say "Syncing the web shell and plugin config"
# Writes capacitor.config.json into the APK's assets, which is where the
# WebView's start URL actually comes from. Skipping this after changing
# MOBILE_APP_ORIGIN would build an APK that still points at the old origin.
npx --no-install cap sync android

[ "$TASK" = "sync" ] && { say "Synced"; exit 0; }

# ----------------------------------------------------------------- gradle ----

GRADLE_ARGS=(
  "-PversionCode=${ANDROID_VERSION_CODE:-1}"
  "-PversionName=${ANDROID_VERSION_NAME:-1.0.0}"
  --no-daemon
)

cd android
case "$TASK" in
  debug)
    say "Building the debug APK"
    ./gradlew :app:assembleDebug "${GRADLE_ARGS[@]}"
    APK="app/build/outputs/apk/debug/app-debug.apk"
    ;;
  release)
    if [ -z "${ANDROID_KEYSTORE_PATH:-}" ]; then
      printf '\n\033[33m%s\033[0m\n' "No ANDROID_KEYSTORE_PATH: the release artifacts will be UNSIGNED.
An unsigned APK cannot be installed on a device or uploaded to Play. See
docs/ANDROID.md, \"Signing\", for how to create and use a release key."
    fi
    say "Building the release APK and AAB"
    ./gradlew :app:assembleRelease :app:bundleRelease "${GRADLE_ARGS[@]}"
    APK="app/build/outputs/apk/release/app-release.apk"
    [ -f "$APK" ] || APK="app/build/outputs/apk/release/app-release-unsigned.apk"
    printf '  AAB     %s\n' "android/app/build/outputs/bundle/release/app-release.aab"
    ;;
  test)
    say "Running JVM unit tests"
    ./gradlew :app:testDebugUnitTest "${GRADLE_ARGS[@]}"
    say "Reports in android/app/build/reports/tests/testDebugUnitTest/index.html"
    exit 0
    ;;
  lint)
    say "Running Android lint"
    ./gradlew :app:lintDebug "${GRADLE_ARGS[@]}"
    exit 0
    ;;
  *)
    die "Unknown task \"$TASK\". One of: debug, release, test, lint, sync."
    ;;
esac

say "Built"
ls -lh "$APK" 2>/dev/null || true
# The label is the one thing worth asserting after every build: it is set in
# three places (capacitor.config.ts, strings.xml, the manifest) and a wrong one
# is only visible on a home screen.
LABEL="$("$ANDROID_HOME"/build-tools/*/aapt2 dump badging "$APK" 2>/dev/null \
  | sed -n "s/^application-label:'\(.*\)'$/\1/p" | head -1)"
printf '  launcher name: %s\n' "${LABEL:-unknown}"
[ "$LABEL" = "Unique" ] || printf '\033[33m  warning: expected the launcher name to be "Unique"\033[0m\n'
