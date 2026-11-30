import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export function validateAppleRuntime(objcMetadata, features, signed, profile) {
  let classList = false;
  let appleClass = false;
  for (const line of objcMetadata.split(/\r?\n/)) {
    if (line.startsWith('Contents of ')) classList = /^Contents of \([^,]+,__objc_classlist\) section$/.test(line.trim());
    if (classList && /^\s+name\s+(?:0x)?[0-9a-fA-F]+\s+PGAppleOauth\s*$/.test(line)) appleClass = true;
  }
  if (!appleClass) throw new Error('missing Apple OAuth native class');
  if (features.OAuth?.extend?.apple !== 'PGAppleOauth') throw new Error('missing Apple OAuth feature registration');
  const granted = object => Array.isArray(object?.['com.apple.developer.applesignin']) && object['com.apple.developer.applesignin'].includes('Default');
  if (!granted(signed)) throw new Error('missing Apple login signed entitlement');
  if (!granted(profile)) throw new Error('missing Apple login provisioning profile grant');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [metadataPath, ...jsonPaths] = process.argv.slice(2);
  if (!metadataPath || jsonPaths.length !== 3) throw new Error('usage: validate-apple-runtime.mjs OBJC_METADATA FEATURES_JSON SIGNED_JSON PROFILE_ENTITLEMENTS_JSON');
  validateAppleRuntime(fs.readFileSync(metadataPath, 'utf8'), ...jsonPaths.map(file => JSON.parse(fs.readFileSync(file, 'utf8'))));
  console.log('Apple OAuth native registration and signing grants verified');
}
