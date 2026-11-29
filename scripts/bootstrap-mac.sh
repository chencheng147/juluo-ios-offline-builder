#!/usr/bin/env bash
# Run on the remote Mac once. Installs the minimum toolchain, downloads the
# offline SDK, and stages the HBuilder-Integrate project for CI.
set -euo pipefail

SDK_URL="${IOS_OFFLINE_SDK_URL:-${1:-}}"
if [[ -z "$SDK_URL" ]]; then
  echo "usage: IOS_OFFLINE_SDK_URL=https://... $0" >&2
  exit 2
fi

xcode-select -p >/dev/null || { echo "Xcode command line tools missing" >&2; exit 1; }
xcodebuild -version

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fL --retry 3 -o "$TMP/sdk.zip" "$SDK_URL"
bash "$ROOT/scripts/bootstrap-offline-project.sh" "$TMP/sdk.zip"

echo
echo "Now open $ROOT/ios/HBuilder-Integrate/HBuilder.xcodeproj on this Mac,"
echo "add Quanquan-Alipay / Quanquan-Maps, set team/signing, build once."
echo "Commit ios/HBuilder-Integrate back to the builder repo."
