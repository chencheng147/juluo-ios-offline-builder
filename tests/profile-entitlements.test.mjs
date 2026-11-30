import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('macOS profile reader extracts signing grants without converting Date and certificate Data', { skip: process.platform !== 'darwin' }, t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-profile-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const profile = path.join(temp, 'profile.plist');
  const output = path.join(temp, 'entitlements.json');
  fs.writeFileSync(profile, '<?xml version="1.0"?><plist version="1.0"><dict><key>CreationDate</key><date>2026-11-30T00:00:00Z</date><key>DeveloperCertificates</key><array><data>AAEC</data></array><key>Entitlements</key><dict><key>com.apple.developer.applesignin</key><array><string>Default</string></array></dict></dict></plist>');
  execFileSync('bash', [fileURLToPath(new URL('../scripts/read-profile-entitlements.sh', import.meta.url)), profile, output]);
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), { 'com.apple.developer.applesignin': ['Default'] });
});
