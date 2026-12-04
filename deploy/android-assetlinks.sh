#!/usr/bin/env bash
#
# Generate the Digital Asset Links file that makes Android App Links work.
#
# Without it, `android:autoVerify="true"` fails quietly: tapping a product link
# or returning from the Paystack payment page opens the browser instead of the
# app. Android does not warn anybody — it just does not use the app.
#
# The file states that this domain vouches for this app, identified by the
# SHA-256 fingerprint of the certificate the APK is signed with. It therefore
# has to be regenerated if the signing key changes, and must list Play's
# certificate too when Play App Signing is enabled (Play re-signs the upload,
# so the fingerprint a device sees is Google's, not yours).
#
# Usage:
#   ANDROID_KEYSTORE_PATH=... ANDROID_KEYSTORE_PASSWORD=... ANDROID_KEY_ALIAS=... \
#     deploy/android-assetlinks.sh > assetlinks.json
#
#   # or from a fingerprint you already have (Play Console > App signing):
#   PLAY_SHA256=AA:BB:... deploy/android-assetlinks.sh > assetlinks.json
#
# Then publish it at exactly:
#   https://<storefront origin>/.well-known/assetlinks.json
# served as application/json over https, with no redirect.
set -euo pipefail

APP_ID="${ANDROID_APP_ID:-com.uniquekitchen.app}"
FINGERPRINTS=()

if [ -n "${PLAY_SHA256:-}" ]; then
  FINGERPRINTS+=("$PLAY_SHA256")
fi

if [ -n "${ANDROID_KEYSTORE_PATH:-}" ]; then
  command -v keytool >/dev/null || { echo "keytool not found; install a JDK" >&2; exit 1; }
  local_fp="$(keytool -list -v \
      -keystore "$ANDROID_KEYSTORE_PATH" \
      -alias "${ANDROID_KEY_ALIAS:?ANDROID_KEY_ALIAS is required}" \
      -storepass "${ANDROID_KEYSTORE_PASSWORD:?ANDROID_KEYSTORE_PASSWORD is required}" 2>/dev/null \
    | sed -n 's/^[[:space:]]*SHA256:[[:space:]]*\(.*\)$/\1/p' | head -1)"
  [ -n "$local_fp" ] || { echo "Could not read a SHA-256 fingerprint from $ANDROID_KEYSTORE_PATH" >&2; exit 1; }
  FINGERPRINTS+=("$local_fp")
fi

if [ ${#FINGERPRINTS[@]} -eq 0 ]; then
  cat >&2 <<'MSG'
Nothing to generate: provide a keystore or a fingerprint.

  ANDROID_KEYSTORE_PATH + ANDROID_KEY_ALIAS + ANDROID_KEYSTORE_PASSWORD
    reads the fingerprint out of your release keystore, or

  PLAY_SHA256
    the "App signing key certificate" SHA-256 from
    Play Console > Release > Setup > App signing. Use this one if Play App
    Signing is enabled, which it is by default.
MSG
  exit 1
fi

# Both certificates may be listed, which is what you want during a migration to
# Play App Signing: devices with either build then verify.
printf '[{\n'
printf '  "relation": ["delegate_permission/common.handle_all_urls"],\n'
printf '  "target": {\n'
printf '    "namespace": "android_app",\n'
printf '    "package_name": "%s",\n' "$APP_ID"
printf '    "sha256_cert_fingerprints": [\n'
for i in "${!FINGERPRINTS[@]}"; do
  sep=","; [ "$i" -eq $(( ${#FINGERPRINTS[@]} - 1 )) ] && sep=""
  printf '      "%s"%s\n' "${FINGERPRINTS[$i]}" "$sep"
done
printf '    ]\n  }\n}]\n'
