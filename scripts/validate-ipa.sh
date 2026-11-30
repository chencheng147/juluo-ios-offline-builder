#!/usr/bin/env bash
# Inspect the exported, signed artifact before either upload route can publish it.
set -euo pipefail
IPA="${1:?ipa path}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
unzip -q "$IPA" -d "$WORK"
APP="$(find "$WORK/Payload" -maxdepth 1 -type d -name '*.app' | head -1)"
[[ -n "$APP" ]]
PLIST=/usr/libexec/PlistBuddy
EXECUTABLE="$("$PLIST" -c 'Print :CFBundleExecutable' "$APP/Info.plist")"
BUNDLE="$("$PLIST" -c 'Print :CFBundleIdentifier' "$APP/Info.plist")"
BUILD="$("$PLIST" -c 'Print :CFBundleVersion' "$APP/Info.plist")"
[[ "$BUNDLE" == com.juluo.app && "$BUILD" =~ ^[0-9]+$ ]]
APP_ID="${IOS_APP_ID:-__UNI__00E5E0E}"
[[ -f "$APP/Pandora/apps/$APP_ID/www/app-config.js" ]]
grep -q "appid=\"$APP_ID\"" "$APP/control.xml"
[[ ! -d "$APP/Pandora/apps/__UNI__33C5XXX" ]]
grep -q 'https://api.code-console.cn' "$APP/Pandora/apps/$APP_ID/www/app-service.js"
node "$(dirname "$0")/validate-native-bundle.mjs" "$APP" "$EXECUTABLE"
node - "$APP/$EXECUTABLE" <<'JS'
const fs = require('node:fs');
const binary = fs.readFileSync(process.argv[2]);
if (!binary.includes(Buffer.from('auth_user')) || binary.includes(Buffer.from('auth_base'))) {
  throw new Error('Alipay native authorization markers must contain auth_user and exclude auth_base');
}
JS
codesign --verify --deep --strict --verbose=2 "$APP"
codesign -dv "$APP" 2>&1 | grep -q '^TeamIdentifier=MPXN9BL2FM$'
security cms -D -i "$APP/embedded.mobileprovision" > "$WORK/profile.plist"
[[ "$("$PLIST" -c 'Print :Entitlements:application-identifier' "$WORK/profile.plist")" == MPXN9BL2FM.com.juluo.app ]]
echo "IPA verified: bundle=$BUNDLE build=$BUILD appid=$APP_ID"
