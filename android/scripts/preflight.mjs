import fs from 'node:fs';
import path from 'node:path';
import { createHash, X509Certificate } from 'node:crypto';
import { validateAppKey } from '../../ios-offline/scripts/configure-appkey.mjs';
const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== '--inputs') {
  console.error('usage: preflight.mjs --inputs <private input directory>');
  process.exit(1);
}
const inputs = path.resolve(args[1]);
const present = name => {
  try { return fs.statSync(path.join(inputs, name)).isFile(); } catch { return false; }
};
const missing = [];
try {
  validateAppKey(fs.readFileSync(path.join(inputs, 'android-appkey.secret'), 'utf8'));
} catch { missing.push('ANDROID_DCLOUD_APPKEY'); }
const sdkFile = path.join(inputs, 'android-sdk-5.34.zip');
if (!present('android-sdk-5.34.zip')) missing.push('ANDROID_OFFLINE_SDK');
if (!['signing.private.json', 'quanquan-release.keystore', 'quanquan-release.cer'].every(present)) missing.push('ANDROID_SIGNING');
const invalid = [];
if (!missing.includes('ANDROID_SIGNING')) {
  try {
    const signing = JSON.parse(fs.readFileSync(path.join(inputs, 'signing.private.json'), 'utf8'));
    const certificate = new X509Certificate(fs.readFileSync(path.join(inputs, 'quanquan-release.cer')));
    const certificateSha256 = createHash('sha256').update(certificate.raw).digest('hex');
    if (certificateSha256 !== '9d1a9c568c453a445054f123128937a699b8e0eb09588d7db94c661f36888882' ||
        signing.alias !== 'quanquan-release' || signing.storeType !== 'JKS' ||
        !['storePassword', 'keyPassword'].every(key => typeof signing[key] === 'string' && signing[key].length > 0) ||
        fs.statSync(path.join(inputs, 'quanquan-release.keystore')).size === 0) throw Error();
  } catch { invalid.push('ANDROID_SIGNING_INVALID'); }
}
let sdkArchiveSha256 = null;
if (!missing.includes('ANDROID_OFFLINE_SDK')) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(sdkFile)) hash.update(chunk);
  sdkArchiveSha256 = hash.digest('hex');
  invalid.push('ANDROID_SDK_BASELINE_NOT_REGISTERED');
}
// Input completeness is separate from a trusted SDK, verified keystore and runtime-bound AppKey.
const inputsPresent = missing.length === 0 && invalid.length === 0;
console.log(JSON.stringify({ ready: false, inputsPresent, runtimeVersion: '5.34', missing, invalid, sdkArchiveSha256 }));
process.exitCode = inputsPresent ? 0 : 2;
