#!/usr/bin/env bash
# Refresh app resources and run CocoaPods in the DCloud HBuilder-Hello project.
set -euo pipefail

SDK_ROOT="${1:?sdk root}"
APP_RESOURCES="${2:?app resources}"
NATIVE_PLUGINS="${3:?native plugins}"
APP_ID="${4:-__UNI__00E5E0E}"
VERSION="${5:-0.1.0}"

PROJECT_DIR="$(find "$SDK_ROOT" -maxdepth 3 -type d -name 'HBuilder-Hello' | head -1)"
if [[ -z "$PROJECT_DIR" ]]; then
  echo "HBuilder-Hello not found under $SDK_ROOT" >&2
  find "$SDK_ROOT" -maxdepth 3 -type d | head -30 >&2
  exit 1
fi

WWW="$PROJECT_DIR/Pandora/apps/$APP_ID/www"
mkdir -p "$WWW"
rsync -a --delete "$APP_RESOURCES/" "$WWW/"

CONTROL="$(find "$PROJECT_DIR" -name control.xml -type f | head -1)"
if [[ -n "$CONTROL" ]]; then
  mkdir -p "$PROJECT_DIR/Pandora/apps/$APP_ID"
  cp "$CONTROL" "$PROJECT_DIR/Pandora/apps/$APP_ID/control.xml"
  sed -i.bak "s/appid=\"[^\"]*\"/appid=\"$APP_ID\"/" "$PROJECT_DIR/Pandora/apps/$APP_ID/control.xml"
  rm -f "$PROJECT_DIR/Pandora/apps/$APP_ID/control.xml.bak"
fi

if [[ -d "$NATIVE_PLUGINS" ]]; then
  mkdir -p "$PROJECT_DIR/nativeplugins"
  rsync -a --delete "$NATIVE_PLUGINS/" "$PROJECT_DIR/nativeplugins/"
fi

if ! command -v pod >/dev/null 2>&1; then
  gem install cocoapods --no-document
fi
ruby "$(dirname "$0")/patch-podfile.rb" "$PROJECT_DIR/Podfile"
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
  --build "${GITHUB_RUN_NUMBER:-1}"

# The DCloud template hardcodes dev-wildcard/another team; replace every
# occurrence so the Pods post_install / base config cannot reintroduce it.
if [[ -n "${PROFILE_UUID:-}" ]]; then
  sed -i.bak "s/dev-wildcard/${PROFILE_UUID}/g; s/YQM5H857L5/MPXN9BL2FM/g; s/iOS Development/Apple Distribution/g; s/iPhone Developer/Apple Distribution/g" "$PROJECT/project.pbxproj"
  rm -f "$PROJECT/project.pbxproj.bak"
fi

printf '%s\n' "$PROJECT_DIR" > "$SDK_ROOT/.juluo-project-dir"
echo "offline project ready: $PROJECT_DIR"
