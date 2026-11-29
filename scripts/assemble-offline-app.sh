#!/usr/bin/env bash
# Copy UniApp app resources and native plugins into the committed offline
# HBuilder project. The Xcode project itself is generated once from the offline
# SDK; this script only refreshes build inputs.
set -euo pipefail

SDK_DIR=""
APP_RESOURCES=""
NATIVE_PLUGINS=""
OUT_DIR=""
APP_ID="__UNI__00E5E0E"
while [[ $# -gt 0 ]]; do
  case "$1" in
    --sdk) SDK_DIR="$2"; shift 2 ;;
    --app-resources) APP_RESOURCES="$2"; shift 2 ;;
    --native-plugins) NATIVE_PLUGINS="$2"; shift 2 ;;
    --out) OUT_DIR="$2"; shift 2 ;;
    --appid) APP_ID="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT_DIR="$ROOT/ios/HBuilder-Integrate"
PROJECT_PATH="$(find "$PROJECT_DIR" -name '*.xcodeproj' -type d 2>/dev/null | head -1)"
if [[ -z "$PROJECT_PATH" ]]; then
  echo "missing Xcode project under ios/HBuilder-Integrate" >&2
  echo "Run scripts/bootstrap-offline-project.sh first." >&2
  exit 1
fi
if [[ ! -d "$APP_RESOURCES" ]]; then
  echo "missing app resources: $APP_RESOURCES" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
rsync -a --delete "$PROJECT_DIR/" "$OUT_DIR/"

WWW_DIR="$OUT_DIR/Pandora/apps/$APP_ID/www"
mkdir -p "$WWW_DIR"
rsync -a --delete "$APP_RESOURCES/" "$WWW_DIR/"

# The SDK project keeps control.xml at the project root or next to Pandora.
CONTROL="$(find "$OUT_DIR" -name control.xml -type f | head -1)"
if [[ -n "$CONTROL" ]]; then
  mkdir -p "$OUT_DIR/Pandora/apps/$APP_ID"
  cp "$CONTROL" "$OUT_DIR/Pandora/apps/$APP_ID/control.xml"
  sed -i.bak "s#<appid>[^<]*</appid>#<appid>$APP_ID</appid>#" "$OUT_DIR/Pandora/apps/$APP_ID/control.xml" 2>/dev/null || true
  rm -f "$OUT_DIR/Pandora/apps/$APP_ID/control.xml.bak"
fi

if [[ -d "$NATIVE_PLUGINS" ]]; then
  mkdir -p "$OUT_DIR/nativeplugins"
  rsync -a --delete "$NATIVE_PLUGINS/" "$OUT_DIR/nativeplugins/"
fi

PROJECT_PATH="$(find "$OUT_DIR" -name '*.xcodeproj' -type d | head -1)"
printf '%s\n' "$PROJECT_PATH" > "$OUT_DIR/project-path.txt"
echo "Assembled offline project at $OUT_DIR"
echo "Xcode project: $PROJECT_PATH"
