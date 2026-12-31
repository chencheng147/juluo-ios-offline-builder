#!/usr/bin/env bash
# Refresh app resources and run CocoaPods in the DCloud HBuilder-Hello project.
set -euo pipefail

SDK_ROOT="${1:?sdk root}"
APP_RESOURCES="${2:?app resources}"
NATIVE_PLUGINS="${3:?native plugins}"
APP_ID="${4:-__UNI__00E5E0E}"
VERSION="${5:-0.1.0}"
BUILD="${6:-${GITHUB_RUN_NUMBER:-1}}"
SOURCE_MANIFEST="${7:?application manifest}"

node "$(dirname "$0")/validate-compiler-runtime.mjs" --resources "$APP_RESOURCES"

PROJECT_DIR="$(find "$SDK_ROOT" -maxdepth 3 -type d -name 'HBuilder-Hello' | head -1)"
if [[ -z "$PROJECT_DIR" ]]; then
  echo "HBuilder-Hello not found under $SDK_ROOT" >&2
  find "$SDK_ROOT" -maxdepth 3 -type d | head -30 >&2
  exit 1
fi

APP_BUNDLE_DIR="$PROJECT_DIR/HBuilder-Hello"
WWW="$APP_BUNDLE_DIR/Pandora/apps/$APP_ID/www"
mkdir -p "$WWW"
rsync -a --delete "$APP_RESOURCES/" "$WWW/"

# The offline SDK ships an empty AppIcon catalog; install the real app icon
# from the built app's brand assets (no separate binary assets in this repo).
BRAND="$APP_RESOURCES/static/brand"
"${PYTHON:-python3}" "$(dirname "$0")/configure-launch-screen.py" --configure \
  "$PROJECT_DIR" "$SOURCE_MANIFEST" "$BRAND/juluo-logo-v4-256.png"
ICON_DIR="$PROJECT_DIR/HBuilder/Images.xcassets/AppIcon.appiconset"
if [[ -f "$BRAND/juluo-logo-v4-1024.png" ]]; then
  mkdir -p "$ICON_DIR"
  cp "$BRAND/juluo-logo-v4-40.png"  "$ICON_DIR/icon-40.png"
  cp "$BRAND/juluo-logo-v4-60.png"  "$ICON_DIR/icon-60.png"
  cp "$BRAND/juluo-logo-v4-58.png"  "$ICON_DIR/icon-58.png"
  cp "$BRAND/juluo-logo-v4-87.png"  "$ICON_DIR/icon-87.png"
  cp "$BRAND/juluo-logo-v4-80.png"  "$ICON_DIR/icon-80.png"
  cp "$BRAND/juluo-logo-v4-120.png" "$ICON_DIR/icon-120.png"
  cp "$BRAND/juluo-logo-v4-180.png" "$ICON_DIR/icon-180.png"
  cp "$BRAND/juluo-logo-v4-152.png" "$ICON_DIR/icon-152.png"
  cp "$BRAND/juluo-logo-v4-167.png" "$ICON_DIR/icon-167.png"
  cp "$BRAND/juluo-logo-v4-1024.png" "$ICON_DIR/icon-1024.png"
  cat > "$ICON_DIR/Contents.json" <<'JSON'
{
  "images" : [
    { "size" : "20x20", "idiom" : "iphone", "filename" : "icon-40.png", "scale" : "2x" },
    { "size" : "20x20", "idiom" : "iphone", "filename" : "icon-60.png", "scale" : "3x" },
    { "size" : "29x29", "idiom" : "iphone", "filename" : "icon-58.png", "scale" : "2x" },
    { "size" : "29x29", "idiom" : "iphone", "filename" : "icon-87.png", "scale" : "3x" },
    { "size" : "40x40", "idiom" : "iphone", "filename" : "icon-80.png", "scale" : "2x" },
    { "size" : "40x40", "idiom" : "iphone", "filename" : "icon-120.png", "scale" : "3x" },
    { "size" : "60x60", "idiom" : "iphone", "filename" : "icon-120.png", "scale" : "2x" },
    { "size" : "60x60", "idiom" : "iphone", "filename" : "icon-180.png", "scale" : "3x" },
    { "size" : "76x76", "idiom" : "ipad", "filename" : "icon-152.png", "scale" : "2x" },
    { "size" : "83.5x83.5", "idiom" : "ipad", "filename" : "icon-167.png", "scale" : "2x" },
    { "size" : "1024x1024", "idiom" : "ios-marketing", "filename" : "icon-1024.png", "scale" : "1x" }
  ],
  "info" : { "version" : 1, "author" : "xcode" }
}
JSON
fi

CONTROL="$APP_BUNDLE_DIR/control.xml"
if [[ -f "$CONTROL" ]]; then
  sed -i.bak "s/appid=\"[^\"]*\"/appid=\"$APP_ID\"/; s/appver=\"[^\"]*\"/appver=\"$VERSION\"/" "$CONTROL"
  rm -f "$CONTROL.bak"
fi

# The SDK ships a sample app that can mask a missing app-resources copy.
rm -rf "$APP_BUNDLE_DIR/Pandora/apps/__UNI__33C5XXX"

if [[ -d "$NATIVE_PLUGINS" ]]; then
  mkdir -p "$PROJECT_DIR/nativeplugins"
  rsync -a --delete "$NATIVE_PLUGINS/" "$PROJECT_DIR/nativeplugins/"
fi

# DCloud .framework files are thin/fat simulator+device bundles. App Store
# rejects x86_64 slices, so stage arm64-only copies for embedding.
EMBED_DIR="$PROJECT_DIR/EmbeddedFrameworks"
rm -rf "$EMBED_DIR"
mkdir -p "$EMBED_DIR"
RUNTIME_FRAMEWORK_DIR=""
for name in DCUniBase DCloudUTSExtAPI DCloudUTSFoundation; do
  src="$PROJECT_DIR/../SDK/Libs/$name.framework"
  if [[ ! -d "$src" ]]; then
    src="$PROJECT_DIR/../SDK/Libs/$name.xcframework/ios-arm64/$name.framework"
  fi
  if [[ ! -f "$src/$name" ]]; then
    echo "missing required iOS device framework: $name" >&2
    exit 1
  fi
  if [[ -z "$RUNTIME_FRAMEWORK_DIR" ]]; then
    RUNTIME_FRAMEWORK_DIR="$(cd "$(dirname "$src")" && pwd)"
  fi
  cp -R "$src" "$EMBED_DIR/$name.framework"
  bin="$EMBED_DIR/$name.framework/$name"
  archs="$(lipo -archs "$bin")"
  if [[ " $archs " != *" arm64 "* ]]; then
    echo "$name has no arm64 device slice: $archs" >&2
    exit 1
  fi
  if [[ "$archs" != arm64 ]]; then
    lipo -thin arm64 "$bin" -output "$bin.arm64"
    mv "$bin.arm64" "$bin"
  fi
  [[ "$(lipo -archs "$bin")" == arm64 ]]
  node "$(dirname "$0")/validate-native-bundle.mjs" --image "$bin"
  echo "staged iOS arm64 framework: $name"
done
printf '%s\n' "$RUNTIME_FRAMEWORK_DIR" > "$PROJECT_DIR/.juluo-runtime-framework-dir"

node "$(dirname "$0")/configure-runtime-modules.mjs" "$PROJECT_DIR" "$SOURCE_MANIFEST"

if ! command -v pod >/dev/null 2>&1; then
  gem install cocoapods --no-document
fi
(cd "$PROJECT_DIR" && pod install)

PROJECT="$PROJECT_DIR/HBuilder-Hello.xcodeproj"
if [[ ! -d "$PROJECT" ]]; then
  echo "missing $PROJECT" >&2
  exit 1
fi

echo "prepare profile=${PROFILE_UUID:-EMPTY}"
ruby "$(dirname "$0")/configure-offline-project.rb" \
  --project "$PROJECT" \
  --plugins "$PROJECT_DIR/nativeplugins" \
  --bundle com.juluo.app \
  --team MPXN9BL2FM \
  --profile "${PROFILE_UUID:-}" \
  --appid "$APP_ID" \
  --version "$VERSION" \
  --build "$BUILD" \
  --manifest "$SOURCE_MANIFEST"

# The DCloud template hardcodes dev-wildcard/another team; replace every
# occurrence so the Pods post_install / base config cannot reintroduce it.
if [[ -n "${PROFILE_UUID:-}" ]]; then
  sed -i.bak "s/dev-wildcard/${PROFILE_UUID}/g; s/YQM5H857L5/MPXN9BL2FM/g; s/iOS Development/Apple Distribution/g; s/iPhone Developer/Apple Distribution/g" "$PROJECT/project.pbxproj"
  rm -f "$PROJECT/project.pbxproj.bak"
fi

printf '%s\n' "$PROJECT_DIR" > "$SDK_ROOT/.juluo-project-dir"
echo "offline project ready: $PROJECT_DIR"
