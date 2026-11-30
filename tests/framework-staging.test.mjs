import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const prepare = fileURLToPath(new URL('../scripts/prepare-offline-sdk.sh', import.meta.url));
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const shellPath = value => value.replaceAll('\\', '/');

test('SDK assembly embeds the iOS device framework shipped inside an xcframework', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-sdk-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const sdk = path.join(temp, 'sdk');
  const project = path.join(sdk, 'SDK/HBuilder-Hello');
  const libs = path.join(sdk, 'SDK/SDK/Libs');
  const resources = path.join(temp, 'resources');
  const bin = path.join(temp, 'bin');
  for (const dir of [project + '/HBuilder-Hello.xcodeproj', resources, bin]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(resources, 'app-config.js'), '/* app fixture */');
  fs.writeFileSync(path.join(resources, 'manifest.json'), JSON.stringify({ plus: { 'uni-app': { compilerVersion: '5.34' } } }));
  fs.writeFileSync(path.join(resources, 'app-config-service.js'), '__uniConfig = {"compilerVersion":"5.34"};');
  fs.mkdirSync(path.join(resources, 'static/brand'), { recursive: true });
  fs.writeFileSync(path.join(resources, 'static/brand/juluo-logo-v4-256.png'), 'brand-fixture');
  fs.mkdirSync(path.join(project, 'HBuilder-Hello'), { recursive: true });
  fs.writeFileSync(path.join(project, 'HBuilder-Hello/LaunchScreen.storyboard'), '<document><label text="HBuilder Hello"/><imageView image="dclogo.png"/></document>');
  fs.writeFileSync(path.join(project, 'Podfile'), "uniapp_subspecs = ['Core', 'Audio']\n");
  fs.writeFileSync(path.join(project, 'uniapp_config.rb'), 'UNIAPP_PLIST_VALUES = { capabilities: { sign_in_with_apple: false } }.freeze\n');
  const manifest = path.join(temp, 'manifest.json');
  fs.writeFileSync(manifest, JSON.stringify({ name: '聚落', 'app-plus': { modules: { Geolocation: {}, OAuth: {} }, distribute: { sdkConfigs: { oauth: { apple: {} } } } } }));
  // External CocoaPods / Ruby / rsync tools are not under test. Exercise the
  // actual assembly entry point, leaving framework selection and files real.
  for (const [name, body] of Object.entries({
    rsync: 'exit 0', pod: 'exit 0', ruby: 'exit 0', lipo: 'echo arm64',
  })) {
    fs.writeFileSync(path.join(bin, name), '#!/usr/bin/env bash\n' + body + '\n', { mode: 0o755 });
  }
  const binary = Buffer.alloc(56);
  binary.writeUInt32LE(0xfeedfacf, 0);
  binary.writeUInt32LE(0x100000c, 4);
  binary.writeUInt32LE(6, 12); // MH_DYLIB
  binary.writeUInt32LE(1, 16);
  binary.writeUInt32LE(24, 20);
  binary.writeUInt32LE(0x32, 32); // LC_BUILD_VERSION
  binary.writeUInt32LE(24, 36);
  binary.writeUInt32LE(2, 40); // PLATFORM_IOS
  for (const name of ['DCUniBase', 'DCloudUTSFoundation', 'DCloudUTSExtAPI']) {
    const container = name === 'DCloudUTSExtAPI' ? `${name}.xcframework/ios-arm64/` : '';
    const framework = path.join(libs, container, name + '.framework');
    fs.mkdirSync(framework, { recursive: true });
    fs.writeFileSync(path.join(framework, name), binary);
  }
  const toolPath = process.platform === 'win32' ? `$(cygpath -u "${shellPath(bin)}")` : shellPath(bin);
  const invocation = `export PATH="${toolPath}:$PATH"\nexport PYTHON="${process.platform === 'win32' ? 'python' : 'python3'}"\nbash "${shellPath(prepare)}" "${shellPath(sdk)}" "${shellPath(resources)}" "${shellPath(temp)}/plugins" __UNI__00E5E0E 0.1.0 129 "${shellPath(manifest)}"`;
  const run = spawnSync(bash, ['-c', invocation], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const staged = path.join(project, 'EmbeddedFrameworks/DCloudUTSExtAPI.framework/DCloudUTSExtAPI');
  assert.ok(fs.existsSync(staged), 'assembly silently omitted the required DCloudUTSExtAPI device library');
  assert.deepEqual(fs.readFileSync(staged), binary);
  assert.match(fs.readFileSync(path.join(project, 'Podfile'), 'utf8'), /'Oauth-Apple'/);
  assert.match(fs.readFileSync(path.join(project, 'uniapp_config.rb'), 'utf8'), /sign_in_with_apple: true/);
  const simulator = Buffer.from(binary);
  simulator.writeUInt32LE(7, 40);
  fs.writeFileSync(path.join(libs, 'DCloudUTSExtAPI.xcframework/ios-arm64/DCloudUTSExtAPI.framework/DCloudUTSExtAPI'), simulator);
  const wrongPlatform = spawnSync(bash, ['-c', invocation], { encoding: 'utf8' });
  assert.notEqual(wrongPlatform.status, 0, 'arm64 simulator binary must fail during assembly');
  assert.match(wrongPlatform.stderr, /not an iOS device binary/);
  fs.rmSync(path.join(libs, 'DCloudUTSExtAPI.xcframework'), { recursive: true });
  const missing = spawnSync(bash, ['-c', invocation], { encoding: 'utf8' });
  assert.notEqual(missing.status, 0, 'a required SDK library must not be silently omitted');
  assert.match(missing.stderr, /missing required iOS device framework: DCloudUTSExtAPI/);
});
