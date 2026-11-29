#!/usr/bin/env bash
# Archive and export a signed IPA from the assembled HBuilder project.
set -euo pipefail

PROJECT_DIR="${1:?project dir}"
OUT_DIR="${2:?output dir}"
mkdir -p "$OUT_DIR"

PROJECT_PATH="$(cat "$PROJECT_DIR/project-path.txt" 2>/dev/null || true)"
if [[ -z "$PROJECT_PATH" || ! -d "$PROJECT_PATH" ]]; then
  PROJECT_PATH="$(find "$PROJECT_DIR" -name '*.xcodeproj' -type d | head -1)"
fi
if [[ -z "$PROJECT_PATH" || ! -d "$PROJECT_PATH" ]]; then
  echo "missing Xcode project under $PROJECT_DIR" >&2
  exit 1
fi

SCHEME="${IOS_SCHEME:-HBuilder}"
if ! xcodebuild -project "$PROJECT_PATH" -list -json 2>/dev/null | grep -q "\"$SCHEME\""; then
  SCHEME="$(xcodebuild -project "$PROJECT_PATH" -list -json 2>/dev/null | ruby -rjson -e 'j=JSON.parse(STDIN.read); puts((j["project"]["schemes"]||[]).first)' 2>/dev/null || true)"
fi
if [[ -z "$SCHEME" ]]; then
  echo "could not determine scheme for $PROJECT_PATH" >&2
  xcodebuild -project "$PROJECT_PATH" -list >&2 || true
  exit 1
fi
echo "using scheme: $SCHEME"

ARCHIVE="$OUT_DIR/juluo.xcarchive"
EXPORT="$OUT_DIR/export"
rm -rf "$ARCHIVE" "$EXPORT"
mkdir -p "$EXPORT"

cat > "$OUT_DIR/ExportOptions.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key><string>app-store-connect</string>
  <key>signingStyle</key><string>manual</string>
  <key>teamID</key><string>MPXN9BL2FM</string>
  <key>uploadSymbols</key><false/>
  <key>destination</key><string>export</string>
</dict>
</plist>
PLIST

xcodebuild \
  -project "$PROJECT_PATH" \
  -scheme "$SCHEME" \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
  CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY='Apple Distribution' \
  DEVELOPMENT_TEAM=MPXN9BL2FM \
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
echo "IPA: $OUT_DIR/juluo.ipa"
