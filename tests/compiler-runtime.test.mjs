import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const cli = fileURLToPath(new URL('../scripts/validate-compiler-runtime.mjs', import.meta.url));

test('packaging refuses resources compiled with 5.26 for the registered 5.34 runtime', t => {
  const resources = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-compiler-'));
  t.after(() => fs.rmSync(resources, { recursive: true, force: true }));
  fs.writeFileSync(path.join(resources, 'manifest.json'), JSON.stringify({ plus: { 'uni-app': { compilerVersion: '5.26' } } }));
  fs.writeFileSync(path.join(resources, 'app-config-service.js'), '__uniConfig = {"compilerVersion":"5.26"};');
  const run = spawnSync(process.execPath, [cli, '--resources', resources], { encoding: 'utf8' });
  assert.notEqual(run.status, 0, 'mismatched compiler and SDK must block packaging');
  assert.match(run.stderr, /compiler 5\.26 does not match.*5\.34/);
});

test('matching resource versions pass while missing, mixed or suppressed checks fail', t => {
  const resources = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-compiler-'));
  t.after(() => fs.rmSync(resources, { recursive: true, force: true }));
  const run = (compiler, serviceVersion, compatible) => {
    fs.writeFileSync(path.join(resources, 'manifest.json'), JSON.stringify({ plus: { 'uni-app': { compilerVersion: compiler }, compatible } }));
    fs.writeFileSync(path.join(resources, 'app-config-service.js'), `__uniConfig = ${JSON.stringify({ compilerVersion: serviceVersion })};`);
    return spawnSync(process.execPath, [cli, '--resources', resources], { encoding: 'utf8' });
  };
  const matching = run('5.34', '5.34');
  assert.equal(matching.status, 0, matching.stderr);
  for (const args of [[undefined, '5.34'], ['5.34', '5.26'], ['5.34', undefined], ['5.34', '5.34', { ignoreVersion: true }]]) {
    const rejected = run(...args);
    assert.notEqual(rejected.status, 0, `invalid resource versions passed: ${JSON.stringify(args)}`);
  }
});

test('native baseline is checked even when replacing an older resource set', t => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-runtime-'));
  t.after(() => fs.rmSync(app, { recursive: true, force: true }));
  const uuids = {
    DCUniBase: '271c0ead5d91334bb5391885e8ffb277',
    DCloudUTSExtAPI: '676c77a6c48c30b79c7f6d7adbe73be6',
    DCloudUTSFoundation: '813b876dcb1c3d2d84e2d2e4bc70aea9',
  };
  for (const [name, uuid] of Object.entries(uuids)) {
    const binary = Buffer.alloc(80);
    binary.writeUInt32LE(0xfeedfacf, 0);
    binary.writeUInt32LE(0x100000c, 4);
    binary.writeUInt32LE(6, 12);
    binary.writeUInt32LE(2, 16);
    binary.writeUInt32LE(48, 20);
    binary.writeUInt32LE(0x32, 32);
    binary.writeUInt32LE(24, 36);
    binary.writeUInt32LE(2, 40);
    binary.writeUInt32LE(0x1b, 56);
    binary.writeUInt32LE(24, 60);
    Buffer.from(uuid, 'hex').copy(binary, 64);
    const dir = path.join(app, 'Frameworks', name + '.framework');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name), binary);
  }
  const run = () => spawnSync(process.execPath, [cli, '--app', app], { encoding: 'utf8' });
  assert.equal(run().status, 0, 'registered native runtime must be accepted without examining the old resources');
  const core = path.join(app, 'Frameworks/DCUniBase.framework/DCUniBase');
  const deviceSlice = fs.readFileSync(core);
  const simulatorSlice = Buffer.from(deviceSlice);
  simulatorSlice.writeUInt32LE(7, 40);
  const universal = Buffer.alloc(8 + 2 * 20);
  universal.writeUInt32BE(0xcafebabe, 0);
  universal.writeUInt32BE(2, 4);
  for (const [index, slice] of [simulatorSlice, deviceSlice].entries()) {
    const entry = 8 + index * 20;
    const offset = universal.length + (index === 0 ? 0 : simulatorSlice.length);
    universal.writeUInt32BE(slice.readUInt32LE(4), entry);
    universal.writeUInt32BE(6, entry + 4);
    universal.writeUInt32BE(offset, entry + 8);
    universal.writeUInt32BE(slice.length, entry + 12);
  }
  fs.writeFileSync(core, Buffer.concat([universal, simulatorSlice, deviceSlice]));
  assert.equal(run().status, 0, 'registered arm64 device slices in a FAT framework must pass');
  const changed = fs.readFileSync(core);
  changed[universal.length + simulatorSlice.length + 64] ^= 1;
  fs.writeFileSync(core, changed);
  const unknown = run();
  assert.notEqual(unknown.status, 0);
  assert.match(unknown.stderr, /unregistered.*DCUniBase.*expected UUID.*got/);
  changed[universal.length + simulatorSlice.length + 64] ^= 1;
  changed.writeUInt32LE(7, universal.length + simulatorSlice.length + 40);
  fs.writeFileSync(core, changed);
  assert.notEqual(run().status, 0, 'simulator must be refused even with the registered UUID');
  fs.rmSync(core);
  assert.notEqual(run().status, 0, 'missing native library must be refused');
});

test('offline builds validate against the framework UUIDs from the verified SDK directory', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-sdk-runtime-'));
  const app = path.join(root, 'App.app');
  const sdk = path.join(root, 'SDK', 'Libs');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const uuids = {
    DCUniBase: '2af6b4c3df9a3c61bf7a193fb1f2f515',
    DCloudUTSExtAPI: '676c77a6c48c30b79c7f6d7adbe73be6',
    DCloudUTSFoundation: '813b876dcb1c3d2d84e2d2e4bc70aea9',
  };
  for (const [name, uuid] of Object.entries(uuids)) {
    const binary = Buffer.alloc(80);
    binary.writeUInt32LE(0xfeedfacf, 0);
    binary.writeUInt32LE(0x100000c, 4);
    binary.writeUInt32LE(6, 12);
    binary.writeUInt32LE(2, 16);
    binary.writeUInt32LE(48, 20);
    binary.writeUInt32LE(0x32, 32);
    binary.writeUInt32LE(24, 36);
    binary.writeUInt32LE(2, 40);
    binary.writeUInt32LE(0x1b, 56);
    binary.writeUInt32LE(24, 60);
    Buffer.from(uuid, 'hex').copy(binary, 64);
    fs.mkdirSync(path.join(sdk, `${name}.framework`), { recursive: true });
    fs.writeFileSync(path.join(sdk, `${name}.framework`, name), binary);
    fs.mkdirSync(path.join(app, 'Frameworks', `${name}.framework`), { recursive: true });
    fs.writeFileSync(path.join(app, 'Frameworks', `${name}.framework`, name), binary);
  }
  const run = () => spawnSync(process.execPath, [cli, '--app', app, '--framework-dir', sdk], { encoding: 'utf8' });
  assert.equal(run().status, 0, run().stderr);
  const core = path.join(app, 'Frameworks/DCUniBase.framework/DCUniBase');
  const changed = fs.readFileSync(core);
  changed[64] ^= 1;
  fs.writeFileSync(core, changed);
  const rejected = run();
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /unregistered.*DCUniBase.*expected UUID.*got/);
});

test('offline runtime lookup selects the iOS device slice from symlinked xcframeworks', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-sdk-symlink-'));
  const app = path.join(root, 'App.app');
  const sdk = path.join(root, 'SDK', 'Libs');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const uuids = {
    DCUniBase: '2af6b4c3df9a3c61bf7a193fb1f2f515',
    DCloudUTSExtAPI: '676c77a6c48c30b79c7f6d7adbe73be6',
    DCloudUTSFoundation: '813b876dcb1c3d2d84e2d2e4bc70aea9',
  };
  for (const [name, uuid] of Object.entries(uuids)) {
    const binary = Buffer.alloc(80);
    binary.writeUInt32LE(0xfeedfacf, 0);
    binary.writeUInt32LE(0x100000c, 4);
    binary.writeUInt32LE(6, 12);
    binary.writeUInt32LE(2, 16);
    binary.writeUInt32LE(48, 20);
    binary.writeUInt32LE(0x32, 32);
    binary.writeUInt32LE(24, 36);
    binary.writeUInt32LE(2, 40);
    binary.writeUInt32LE(0x1b, 56);
    binary.writeUInt32LE(24, 60);
    Buffer.from(uuid, 'hex').copy(binary, 64);
    const framework = name === 'DCloudUTSExtAPI'
      ? path.join(root, 'real-libs', `${name}.xcframework`, 'ios-arm64', `${name}.framework`)
      : path.join(root, 'real-libs', `${name}.framework`);
    fs.mkdirSync(framework, { recursive: true });
    fs.writeFileSync(path.join(framework, name), binary);
    const appFramework = path.join(app, 'Frameworks', name + '.framework');
    fs.mkdirSync(appFramework, { recursive: true });
    fs.writeFileSync(path.join(appFramework, name), binary);
  }
  const simulatorFramework = path.join(root, 'real-libs', 'DCloudUTSExtAPI.xcframework', 'ios-arm64_x86_64-simulator', 'DCloudUTSExtAPI.framework');
  fs.mkdirSync(simulatorFramework, { recursive: true });
  const simulatorBinary = fs.readFileSync(path.join(root, 'real-libs', 'DCloudUTSExtAPI.xcframework', 'ios-arm64', 'DCloudUTSExtAPI.framework', 'DCloudUTSExtAPI'));
  simulatorBinary.writeUInt32LE(7, 40);
  fs.writeFileSync(path.join(simulatorFramework, 'DCloudUTSExtAPI'), simulatorBinary);
  fs.mkdirSync(sdk, { recursive: true });
  fs.symlinkSync(path.join(root, 'real-libs', 'DCUniBase.framework'), path.join(sdk, 'DCUniBase.framework'), 'junction');
  fs.symlinkSync(path.join(root, 'real-libs', 'DCloudUTSFoundation.framework'), path.join(sdk, 'DCloudUTSFoundation.framework'), 'junction');
  fs.symlinkSync(path.join(root, 'real-libs', 'DCloudUTSExtAPI.xcframework'), path.join(sdk, 'DCloudUTSExtAPI.xcframework'), 'junction');
  const run = spawnSync(process.execPath, [cli, '--app', app, '--framework-dir', sdk], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});

test('source package versions and SDK archive must match the registered baseline', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-version-input-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const pkg = path.join(temp, 'package.json');
  const dependencies = {
    '@dcloudio/uni-app': '3.0.0-5030420261029002',
    '@dcloudio/uni-app-plus': '3.0.0-5030420261029002',
    '@dcloudio/uni-components': '3.0.0-5030420261029002',
    '@dcloudio/uni-h5': '3.0.0-5030420261029002',
    '@dcloudio/uni-mp-weixin': '3.0.0-5030420261029002',
    '@dcloudio/uni-cli-shared': '3.0.0-5030420261029002',
    '@dcloudio/vite-plugin-uni': '3.0.0-5030420261029002',
    '@dcloudio/types': '3.4.32',
  };
  fs.writeFileSync(pkg, JSON.stringify({ dependencies }));
  const run = () => spawnSync(process.execPath, [cli, '--package', pkg], { encoding: 'utf8' });
  assert.equal(run().status, 0, 'the official locked compiler packages must pass');
  dependencies['@dcloudio/uni-app-plus'] = '3.0.0-5020620260917001';
  fs.writeFileSync(pkg, JSON.stringify({ dependencies }));
  assert.notEqual(run().status, 0, 'mixed package versions must fail');
  fs.writeFileSync(pkg, '{}');
  assert.notEqual(run().status, 0, 'missing compiler packages must fail');
  const sdk = path.join(temp, 'sdk.zip');
  fs.writeFileSync(sdk, 'not the registered SDK');
  const wrongSdk = spawnSync(process.execPath, [cli, '--sdk-zip', sdk], { encoding: 'utf8' });
  assert.notEqual(wrongSdk.status, 0);
  assert.match(wrongSdk.stderr, /SDK archive does not match/);
});
