#!/usr/bin/env bash
# Upload the exported IPA with the App Store Connect API key.
set -euo pipefail

IPA="${1:?ipa path}"
KEY_ID="${ASC_API_KEY_ID:?ASC_API_KEY_ID}"
ISSUER_ID="${ASC_API_KEY_ISSUER_ID:?ASC_API_KEY_ISSUER_ID}"
KEY_PATH="${ASC_KEY_PATH:-.secrets/AuthKey_KV696W6V28.p8}"

[[ -f "$IPA" && -f "$KEY_PATH" ]]
mkdir -p "$HOME/.appstoreconnect/private_keys"
cp "$KEY_PATH" "$HOME/.appstoreconnect/private_keys/AuthKey_${KEY_ID}.p8"
chmod 600 "$HOME/.appstoreconnect/private_keys/AuthKey_${KEY_ID}.p8"

xcrun altool --upload-app \
  --type ios \
  --file "$IPA" \
  --apiKey "$KEY_ID" \
  --apiIssuer "$ISSUER_ID" \
  --verbose
