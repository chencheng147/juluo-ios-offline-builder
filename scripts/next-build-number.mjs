import fs from 'node:fs';
import crypto from 'node:crypto';

const keyId = process.env.ASC_API_KEY_ID;
const issuer = process.env.ASC_API_KEY_ISSUER_ID;
const keyPath = process.env.ASC_KEY_PATH;
const appId = process.env.ASC_APP_ID || '6840309722';
const floor = Number(process.env.IOS_BUILD_FLOOR || 124);

if (!keyId || !issuer || !keyPath) {
  throw new Error('ASC_API_KEY_ID / ASC_API_KEY_ISSUER_ID / ASC_KEY_PATH are required');
}

const key = fs.readFileSync(keyPath, 'utf8');
const b64 = (value) =>
  Buffer.from(value).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const b64json = (value) => b64(JSON.stringify(value));
const now = Math.floor(Date.now() / 1000);
const head = b64json({ alg: 'ES256', kid: keyId, typ: 'JWT' });
const payload = b64json({ iss: issuer, exp: now + 600, aud: 'appstoreconnect-v1' });
const signature = crypto.sign('sha256', Buffer.from(`${head}.${payload}`), {
  key,
  dsaEncoding: 'ieee-p1363',
});
const jwt = `${head}.${payload}.${b64(signature)}`;

let url = `https://api.appstoreconnect.apple.com/v1/builds?filter[app]=${encodeURIComponent(appId)}&fields[builds]=version,uploadedDate&limit=200`;
const versions = [];
while (url) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${jwt}` } });
  if (!response.ok) {
    throw new Error(`ASC builds request failed: ${response.status} ${await response.text()}`);
  }
  const body = await response.json();
  for (const build of body.data || []) {
    const version = Number(build.attributes?.version);
    if (Number.isInteger(version)) versions.push(version);
  }
  url = body.links?.next || '';
}

const max = versions.length ? Math.max(...versions) : 0;
const next = Math.max(max, floor) + 1;
process.stdout.write(String(next));
