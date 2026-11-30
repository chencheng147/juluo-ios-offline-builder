#!/usr/bin/env bash
set -euo pipefail
PROFILE="${1:?decoded provisioning profile}"
OUTPUT="${2:?entitlements JSON output}"
TEMP="$(mktemp)"
trap 'rm -f "$TEMP"' EXIT
# Profiles contain Date and certificate Data values which JSON cannot represent.
plutil -extract Entitlements xml1 -o "$TEMP" "$PROFILE"
plutil -convert json -o "$OUTPUT" "$TEMP"
