#!/usr/bin/env bash
# Archive and export a signed IPA from the assembled HBuilder project.
set -euo pipefail

PROJECT_DIR="${1:?project dir}"
OUT_DIR="${2:?output dir}"
mkdir -p "$OUT_DIR"
PROJECT_DIR="$(cd "$PROJECT_DIR" && pwd)"
OUT_DIR="$(cd "$OUT_DIR" && pwd)"

PROJECT_PATH="$(find "$PROJECT_DIR" -maxdepth 2 -name '*.xcodeproj' -type d | head -1)"
WORKSPACE_PATH="$(find "$PROJECT_DIR" -maxdepth 2 -name '*.xcworkspace' -type d | head -1)"
if [[ -z "$PROJECT_PATH" || ! -d "$PROJECT_PATH" ]]; then
  echo "missing Xcode project under $PROJECT_DIR" >&2
  exit 1
fi

SCHEME="${IOS_SCHEME:-HBuilder}"
if [[ -n "$WORKSPACE_PATH" ]]; then
  BUILD_ARG=(-workspace "$WORKSPACE_PATH")
  if ! xcodebuild -workspace "$WORKSPACE_PATH" -list -json 2>/dev/null | grep -q "\"$SCHEME\""; then
    SCHEME="$(xcodebuild -workspace "$WORKSPACE_PATH" -list -json 2>/dev/null | ruby -rjson -e 'j=JSON.parse(STDIN.read); puts((j["workspace"]["schemes"]||[]).first)' 2>/dev/null || true)"
  fi
else
  BUILD_ARG=(-project "$PROJECT_PATH")
  if ! xcodebuild -project "$PROJECT_PATH" -list -json 2>/dev/null | grep -q "\"$SCHEME\""; then
    SCHEME="$(xcodebuild -project "$PROJECT_PATH" -list -json 2>/dev/null | ruby -rjson -e 'j=JSON.parse(STDIN.read); puts((j["project"]["schemes"]||[]).first)' 2>/dev/null || true)"
  fi
fi
if [[ -z "$SCHEME" ]]; then
  echo "could not determine scheme" >&2
  exit 1
fi
echo "using scheme: $SCHEME"

ARCHIVE="$OUT_DIR/juluo.xcarchive"
EXPORT="$OUT_DIR/export"
rm -rf "$ARCHIVE" "$EXPORT"
mkdir -p "$EXPORT"

cat > "$OUT_DIR/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>signingStyle</key><string>manual</string>
  <key>teamID</key><string>MPXN9BL2FM</string>
  <key>uploadSymbols</key><false/>
  <key>destination</key><string>export</string>
  <key>provisioningProfiles</key>
  <dict>
    <key>com.juluo.app</key>
    <string>${PROFILE_UUID:-}</string>
  </dict>
</dict>
</plist>
PLIST

HEADER_PATHS="$(
  {
    find "$(dirname "$PROJECT_DIR")" -maxdepth 4 -type d -name inc -print
    find "$(dirname "$PROJECT_DIR")" -maxdepth 5 -type d -path '*/inc/*' -print
    find "$PROJECT_DIR" -maxdepth 4 -type d \( -name inc -o -path '*/nativeplugins/*/ios' \) -print
  } | paste -sd' ' -
)"
echo "header paths: $HEADER_PATHS"

xcodebuild \
  "${BUILD_ARG[@]}" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  -derivedDataPath "$OUT_DIR/DerivedData" \
  HEADER_SEARCH_PATHS="$HEADER_PATHS" \
  OTHER_CODE_SIGN_FLAGS="--keychain build.keychain" \
  archive

xcodebuild -exportArchive \
  -archivePath "$ARCHIVE" \
  -exportPath "$EXPORT" \
  -exportOptionsPlist "$OUT_DIR/ExportOptions.plist"

IPA="$(find "$EXPORT" -name '*.ipa' -type f | head -1)"
if [[ -z "$IPA" ]]; then
  echo "no IPA produced" >&2
  exit 1
fi
cp "$IPA" "$OUT_DIR/juluo.ipa"
APP_ID="${IOS_APP_ID:-__UNI__00E5E0E}"
if ! unzip -l "$OUT_DIR/juluo.ipa" | grep -q "Pandora/apps/$APP_ID/www/app-config.js"; then
  echo "IPA is missing app resources for $APP_ID" >&2
  exit 1
fi
if ! unzip -p "$OUT_DIR/juluo.ipa" 'Payload/HBuilder.app/control.xml' | grep -q "appid=\"$APP_ID\""; then
  echo "IPA control.xml does not point to $APP_ID" >&2
  exit 1
fi
if ! unzip -l "$OUT_DIR/juluo.ipa" | grep -q 'Frameworks/DCUniBase.framework/DCUniBase'; then
  echo "IPA is missing Frameworks/DCUniBase.framework" >&2
  exit 1
fi
echo "IPA: $OUT_DIR/juluo.ipa"


