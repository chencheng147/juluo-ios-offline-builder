import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const script = fileURLToPath(new URL('../scripts/preflight.mjs', import.meta.url));
test('Android build reports every absent prerequisite without exposing signing credentials', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-android-'));
  try {
    const result = spawnSync(process.execPath, [script, '--inputs', dir], {encoding:'utf8'});
    assert.equal(result.status, 2);
    const report = JSON.parse(result.stdout);
    assert.equal(report.ready, false);
    assert.deepEqual(report.missing, ['ANDROID_DCLOUD_APPKEY', 'ANDROID_OFFLINE_SDK', 'ANDROID_SIGNING']);
    assert.equal(report.runtimeVersion, '5.34');
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('Android input gate rejects a placeholder AppKey without echoing its content', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'juluo-android-'));
  try {
    fs.writeFileSync(path.join(dir,'android-appkey.secret'),'YOUR_APPKEY_HERE');
    const result=spawnSync(process.execPath,[script,'--inputs',dir],{encoding:'utf8'});
    assert.equal(result.status,2);
    const report=JSON.parse(result.stdout);
    assert.ok(report.missing.includes('ANDROID_DCLOUD_APPKEY'));
    assert.ok(!JSON.stringify(report).includes('YOUR_APPKEY_HERE'));
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('an arbitrary SDK archive cannot make Android build ready', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'juluo-android-'));
  try {
    fs.writeFileSync(path.join(dir,'android-sdk-5.34.zip'),'untrusted SDK archive');
    const result=spawnSync(process.execPath,[script,'--inputs',dir],{encoding:'utf8'});
    assert.equal(result.status,2);
    const report=JSON.parse(result.stdout);
    assert.equal(report.ready,false);
    assert.ok(report.invalid.includes('ANDROID_SDK_BASELINE_NOT_REGISTERED'));
    assert.match(report.sdkArchiveSha256,/^[a-f0-9]{64}$/);
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});

test('invalid signing settings are reported without disclosing passwords', () => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'juluo-android-'));
  const password='private-signing-fixture-do-not-log';
  try {
    fs.writeFileSync(path.join(dir,'signing.private.json'),JSON.stringify({storePassword:password}));
    fs.writeFileSync(path.join(dir,'quanquan-release.keystore'),'invalid fixture');
    fs.writeFileSync(path.join(dir,'quanquan-release.cer'),'invalid fixture');
    const result=spawnSync(process.execPath,[script,'--inputs',dir],{encoding:'utf8'});
    assert.equal(result.status,2);
    const report=JSON.parse(result.stdout);
    assert.ok(report.invalid.includes('ANDROID_SIGNING_INVALID'));
    assert.ok(!(result.stdout+result.stderr).includes(password));
  } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
