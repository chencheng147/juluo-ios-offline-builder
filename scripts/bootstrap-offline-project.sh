#!/usr/bin/env bash
# One-time Mac helper: unpack the DCloud iOS offline SDK and stage its
# HBuilder-Integrate Xcode project into this builder repo.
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
PROJECT="$(find "$WORK/sdk" -name 'HBuilder.xcodeproj' -type d | head -1)"
if [[ -z "$PROJECT" ]]; then
  echo "HBuilder.xcodeproj not found in SDK zip" >&2
  find "$WORK/sdk" -maxdepth 3 -type d | head -30 >&2
  exit 1
fi

SRC_DIR="$(dirname "$PROJECT")"
DEST="$ROOT/ios/HBuilder-Integrate"
rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
cp -R "$SRC_DIR" "$DEST"
find "$DEST" -name 'xcuserdata' -type d -prune -exec rm -rf {} +

echo "Staged offline project at: $DEST"
echo "Next: open it on the Mac, add Quanquan-Alipay/Quanquan-Maps, set signing, build once."
echo "Then commit ios/HBuilder-Integrate (without build/, Pods/, signing files)."
