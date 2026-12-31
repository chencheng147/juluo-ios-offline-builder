#!/usr/bin/env bash
# Replace the JS resources inside an already-built IPA and re-sign it.
# This is the zero-Mac / zero-DCloud path for JS-only changes. It cannot update
# native code or native plugins; those still require a full rebuild.
set -euo pipefail

BASE_IPA="${1:?base ipa}"
RESOURCES="${2:?app resources dir}"
OUT_IPA="${3:?out ipa}"
BUILD_NUMBER="${4:?build number}"
PROFILE="${PROFILE_PATH:?PROFILE_PATH}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

unzip -q "$BASE_IPA" -d "$WORK/app"
APP="$(find "$WORK/app/Payload" -maxdepth 1 -name '*.app' -type d | head -1)"
if [[ -z "$APP" ]]; then
  echo "no Payload/*.app in $BASE_IPA" >&2
  exit 1
fi

# Check the actual base runtime against the new resources before replacement.
node "$(dirname "$0")/validate-compiler-runtime.mjs" --app "$APP" --resources "$RESOURCES"

# Capture the existing entitlements before touching the bundle.
codesign -d --entitlements :- "$APP" > "$WORK/entitlements.plist" 2>/dev/null || true
if [[ ! -s "$WORK/entitlements.plist" ]]; then
  echo "failed to capture entitlements from $APP" >&2
  exit 1
fi

APP_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
WWW="$APP/Pandora/apps/__UNI__00E5E0E/www"
if [[ ! -d "$WWW" ]]; then
  echo "missing $WWW in base ipa" >&2
  exit 1
fi
rsync -a --delete "$RESOURCES/" "$WWW/"
node "$(dirname "$0")/validate-compiler-runtime.mjs" --app "$APP" --resources "$WWW"

cp "$PROFILE" "$APP/embedded.mobileprovision"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $BUILD_NUMBER" "$APP/Info.plist"

# Keep the resource-resign path aligned with full offline builds. The base IPA
# can carry privacy keys from a previous app version, so merge the current
# source manifest before signing and validating the artifact.
MANIFEST="${IOS_SOURCE_MANIFEST:-./src/apps/mobile/src/manifest.json}"
test -f "$MANIFEST"
node "$(dirname "$0")/configure-manifest-plist.mjs" --merge "$APP/Info.plist" "$MANIFEST"

EXECUTABLE="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$APP/Info.plist")"
if [[ -n "$EXECUTABLE" && -f "$APP/$EXECUTABLE" ]]; then
  python3 "$(dirname "$0")/patch-auth-user.py" "$APP/$EXECUTABLE"
fi

# Remove all old signatures before re-signing.
find "$APP" -name '_CodeSignature' -type d -prune -exec rm -rf {} +
find "$APP/Frameworks" -maxdepth 2 -type d -name '*.framework' -print0 2>/dev/null \
  | while IFS= read -r -d '' fw; do
      codesign --force --sign 'Apple Distribution' --timestamp "$fw"
    done
codesign --force --sign 'Apple Distribution' --timestamp \
  --entitlements "$WORK/entitlements.plist" "$APP"
codesign --verify --deep --strict "$APP"

mkdir -p "$(dirname "$OUT_IPA")"
OUT_IPA="$(cd "$(dirname "$OUT_IPA")" && pwd)/$(basename "$OUT_IPA")"
rm -f "$OUT_IPA"
(cd "$WORK/app" && zip -qry "$OUT_IPA" Payload)
echo "Resigned IPA: $OUT_IPA ($(du -h "$OUT_IPA" | cut -f1))"
echo "bundle=$APP_ID build=$BUILD_NUMBER"
