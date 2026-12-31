#!/usr/bin/env bash
# Upload the exported IPA with the App Store Connect API key.
set -euo pipefail

IPA="${1:?ipa path}"
RUNTIME_FRAMEWORK_DIR="${2:-}"
KEY_ID="${ASC_API_KEY_ID:?ASC_API_KEY_ID}"
ISSUER_ID="${ASC_API_KEY_ISSUER_ID:?ASC_API_KEY_ISSUER_ID}"
KEY_PATH="${ASC_KEY_PATH:-.secrets/AuthKey_KV696W6V28.p8}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
if [[ "$IPA" != /* ]]; then
  IPA="$REPO_ROOT/${IPA#./}"
fi
if [[ "$KEY_PATH" != /* ]]; then
  KEY_PATH="$REPO_ROOT/${KEY_PATH#./}"
fi
if [[ ! -f "$IPA" ]]; then
  echo "IPA not found: $IPA (working directory: $PWD)" >&2
  exit 1
fi
if [[ ! -f "$KEY_PATH" ]]; then
  echo "App Store Connect API key not found: $KEY_PATH" >&2
  exit 1
fi
if [[ -n "$RUNTIME_FRAMEWORK_DIR" ]]; then
  bash "$(dirname "$0")/validate-ipa.sh" "$IPA" "$RUNTIME_FRAMEWORK_DIR"
else
  bash "$(dirname "$0")/validate-ipa.sh" "$IPA"
fi
BUILD_PLIST="$(mktemp)"
trap 'rm -f "$BUILD_PLIST"' EXIT
unzip -p "$IPA" 'Payload/*.app/Info.plist' > "$BUILD_PLIST"
BUILD_NUMBER="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$BUILD_PLIST")"
NEXT_BUILD="$(node "$(dirname "$0")/next-build-number.mjs")"
if (( BUILD_NUMBER < NEXT_BUILD )); then
  echo "build $BUILD_NUMBER is not newer than existing ASC builds; next is $NEXT_BUILD" >&2
  exit 1
fi
if [[ -n "${IOS_BUILD_NUMBER:-}" && "$BUILD_NUMBER" != "$IOS_BUILD_NUMBER" ]]; then
  echo "artifact build $BUILD_NUMBER differs from requested $IOS_BUILD_NUMBER" >&2
  exit 1
fi
mkdir -p "$HOME/.appstoreconnect/private_keys"
cp "$KEY_PATH" "$HOME/.appstoreconnect/private_keys/AuthKey_${KEY_ID}.p8"
chmod 600 "$HOME/.appstoreconnect/private_keys/AuthKey_${KEY_ID}.p8"

xcrun altool --upload-app \
  --type ios \
  --file "$IPA" \
  --apiKey "$KEY_ID" \
  --apiIssuer "$ISSUER_ID" \
  --verbose
