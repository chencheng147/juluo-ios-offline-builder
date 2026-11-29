#!/usr/bin/env bash
# Archive and export a signed IPA from the assembled HBuilder-Integrate project.
set -euo pipefail

PROJECT_DIR="${1:?project dir}"
OUT_DIR="${2:?output dir}"
mkdir -p "$OUT_DIR"

PROJECT="$PROJECT_DIR/HBuilder.xcodeproj"
if [[ ! -d "$PROJECT" ]]; then
  echo "missing $PROJECT" >&2
  exit 1
fi

ARCHIVE="$OUT_DIR/juluo.xcarchive"
EXPORT="$OUT_DIR/export"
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
  -project "$PROJECT" \
  -scheme HBuilder \
  -configuration Release \
  -destination 'generic/platform=iOS' \
  -archivePath "$ARCHIVE" \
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
