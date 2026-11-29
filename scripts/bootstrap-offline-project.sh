#!/usr/bin/env bash
# One-time/CI helper: unpack the DCloud iOS offline SDK and stage its
# offline app project into this builder repo.
set -euo pipefail

SDK_ZIP="${1:-}"
if [[ -z "$SDK_ZIP" || ! -f "$SDK_ZIP" ]]; then
  echo "usage: $0 /path/to/ios-offline-sdk.zip" >&2
  exit 2
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

unzip -q "$SDK_ZIP" -d "$WORK/sdk"
rm -rf "$WORK/sdk/__MACOSX"

# The SDK ships HBuilder-Hello (offline app project). Older/newer zips may use
# HBuilder-Integrate; accept either, then fall back to a project search.
SRC_DIR="$(find "$WORK/sdk" -maxdepth 3 -type d \( -name 'HBuilder-Hello' -o -name 'HBuilder-Integrate' \) | head -1)"
if [[ -z "$SRC_DIR" ]]; then
  PROJECT="$(find "$WORK/sdk" -name '*.xcodeproj' -type d | head -1)"
  if [[ -z "$PROJECT" ]]; then
    echo "no HBuilder-Hello/HBuilder-Integrate/*.xcodeproj found in SDK zip" >&2
    find "$WORK/sdk" -maxdepth 3 -type d | head -40 >&2
    exit 1
  fi
  SRC_DIR="$(dirname "$PROJECT")"
fi

DEST="$ROOT/ios/HBuilder-Integrate"
rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
cp -R "$SRC_DIR" "$DEST"
find "$DEST" -name 'xcuserdata' -type d -prune -exec rm -rf {} +

PROJECT_PATH="$(find "$DEST" -name '*.xcodeproj' -type d | head -1)"
echo "Staged offline project at: $DEST"
echo "Xcode project: $PROJECT_PATH"
echo "Next: run scripts/configure-offline-project.rb to set signing and native plugins."
