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
plutil -convert json -o "$WORK/Info.json" "$APP/Info.plist"
node "$(dirname "$0")/configure-manifest-plist.mjs" --validate-json \
  "$WORK/Info.json" "${IOS_SOURCE_MANIFEST:-./src/apps/mobile/src/manifest.json}"
node "$(dirname "$0")/configure-manifest-plist.mjs" --validate-localizations \
  "$APP" "${IOS_SOURCE_MANIFEST:-./src/apps/mobile/src/manifest.json}"
"${PYTHON:-python3}" "$(dirname "$0")/configure-launch-screen.py" --validate-app \
  "$APP" "${IOS_SOURCE_MANIFEST:-./src/apps/mobile/src/manifest.json}" \
  "${IOS_LAUNCH_LOGO:-./src/apps/mobile/src/static/brand/juluo-logo-v4-256.png}"
node --input-type=module - "$WORK/Info.json" "$(dirname "$0")/configure-appkey.mjs" <<'JS'
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const { validateArtifactAppKey } = await import(pathToFileURL(process.argv[3]));
const info = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
validateArtifactAppKey(info.dcloud_appkey, process.env.IOS_DCLOUD_APPKEY);
JS
node - "$WORK/Info.json" <<'JS'
const fs = require('node:fs');
const info = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
if (!info.CFBundleURLTypes?.some(item => item.CFBundleURLSchemes?.includes('quanquan-alipay-auth'))) throw new Error('missing Alipay App callback scheme');
if (!['alipays', 'alipay'].every(scheme => info.LSApplicationQueriesSchemes?.includes(scheme))) throw new Error('missing Alipay query schemes');
if (!info.dcloud_uniplugins?.some(group => group.hooksClass === 'QQAlipayAppHook' && group.plugins?.some(plugin => plugin.name === 'Quanquan-Alipay' && plugin.class === 'QQAlipayModule'))) throw new Error('missing Alipay native plugin or callback hook registration');
JS
APP_ID="${IOS_APP_ID:-__UNI__00E5E0E}"
[[ -f "$APP/Pandora/apps/$APP_ID/www/app-config.js" ]]
grep -q "appid=\"$APP_ID\"" "$APP/control.xml"
[[ ! -d "$APP/Pandora/apps/__UNI__33C5XXX" ]]
if [[ -n "${2:-}" ]]; then
  node "$(dirname "$0")/validate-compiler-runtime.mjs" --app "$APP" --framework-dir "$2" --resources "$APP/Pandora/apps/$APP_ID/www"
else
  node "$(dirname "$0")/validate-compiler-runtime.mjs" --app "$APP" --resources "$APP/Pandora/apps/$APP_ID/www"
fi
node "$(dirname "$0")/validate-release-features.mjs" "$APP/Pandora/apps/$APP_ID/www"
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
codesign -d --entitlements :- "$APP" > "$WORK/signed-entitlements.plist"
plutil -convert json -o "$WORK/signed-entitlements.json" "$WORK/signed-entitlements.plist"
bash "$(dirname "$0")/read-profile-entitlements.sh" "$WORK/profile.plist" "$WORK/profile-entitlements.json"
plutil -convert json -o "$WORK/features.json" "$APP/PandoraApi.bundle/feature.plist"
xcrun otool -ov "$APP/$EXECUTABLE" > "$WORK/objc-metadata.txt"
xcrun nm -u "$APP/$EXECUTABLE" > "$WORK/undefined-symbols.txt"
node "$(dirname "$0")/validate-secure-session.mjs" \
  "$WORK/objc-metadata.txt" "$WORK/Info.json" "$WORK/undefined-symbols.txt" "$APP/Pandora/apps/$APP_ID/www/app-service.js"
node "$(dirname "$0")/validate-apple-runtime.mjs" \
  "$WORK/objc-metadata.txt" "$WORK/features.json" "$WORK/signed-entitlements.json" "$WORK/profile-entitlements.json"

echo "IPA verified: bundle=$BUNDLE build=$BUILD appid=$APP_ID"
