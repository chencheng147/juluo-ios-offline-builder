#!/usr/bin/env bash
# Copy UniApp app resources and native plugins into the committed offline
# HBuilder-Integrate project. The Xcode project itself is generated once on the
# remote Mac and committed; this script only refreshes build inputs.
set -euo pipefail

SDK_DIR=""
APP_RESOURCES=""
NATIVE_PLUGINS=""
OUT_DIR=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --sdk) SDK_DIR="$2"; shift 2 ;;
    --app-resources) APP_RESOURCES="$2"; shift 2 ;;
    --native-plugins) NATIVE_PLUGINS="$2"; shift 2 ;;
    --out) OUT_DIR="$2"; shift 2 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT_DIR="$ROOT/ios/HBuilder-Integrate"
if [[ ! -d "$PROJECT_DIR/HBuilder.xcodeproj" ]]; then
  echo "missing ios/HBuilder-Integrate/HBuilder.xcodeproj" >&2
  echo "Run scripts/bootstrap-offline-project.sh on the Mac once and commit the result." >&2
  exit 1
fi
if [[ ! -d "$APP_RESOURCES" ]]; then
  echo "missing app resources: $APP_RESOURCES" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
rsync -a --delete "$PROJECT_DIR/" "$OUT_DIR/"

APP_ID="__UNI__00E5E0E"
WWW_DIR="$OUT_DIR/Pandora/apps/$APP_ID/www"
mkdir -p "$WWW_DIR"
rsync -a --delete "$APP_RESOURCES/" "$WWW_DIR/"

CONTROL="$(find "$OUT_DIR" -name control.xml -type f | head -1)"
if [[ -n "$CONTROL" ]]; then
  mkdir -p "$(dirname "$CONTROL")"
  cp "$CONTROL" "$OUT_DIR/Pandora/apps/$APP_ID/control.xml" 2>/dev/null || true
fi

if [[ -d "$NATIVE_PLUGINS" ]]; then
  mkdir -p "$OUT_DIR/nativeplugins"
  rsync -a --delete "$NATIVE_PLUGINS/" "$OUT_DIR/nativeplugins/"
fi

echo "Assembled offline project at $OUT_DIR"
