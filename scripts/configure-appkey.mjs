import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function validateAppKey(value, expected) {
  // Structural validation only: portal binding and runtime validity need real evidence.
  if (typeof value !== 'string' || !/^[!-~]{16,4096}$/.test(value) || /appkey|placeholder|example/i.test(value)) {
    throw new Error('missing or invalid offline DCloud AppKey');
  }
  if (expected !== undefined && value !== expected) throw new Error('offline DCloud AppKey does not match configured credential');
}

export function validateArtifactAppKey(value, expected) {
  validateAppKey(expected);
  validateAppKey(value, expected);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const key = process.env.IOS_DCLOUD_APPKEY;
  validateAppKey(key);
  const plist = process.argv[2];
  if (plist) {
    const host = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8' }));
    host.dcloud_appkey = key;
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-appkey-'));
    try {
      const json = path.join(temp, 'Info.json');
      fs.writeFileSync(json, JSON.stringify(host), { mode: 0o600 });
      execFileSync('plutil', ['-convert', 'xml1', '-o', plist, json], { stdio: 'pipe' });
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
  console.log(plist ? 'offline DCloud AppKey injected' : 'offline DCloud AppKey secret present');
}
