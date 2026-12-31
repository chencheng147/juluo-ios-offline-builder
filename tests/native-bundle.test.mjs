import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { validateNativeBundle } from '../scripts/validate-native-bundle.mjs';

function image(dependencies = [], { cpu = 0x100000c, platform = 2, rpaths = ['@executable_path/Frameworks'] } = {}) {
  const commands = [];
  const build = Buffer.alloc(24);
  build.writeUInt32LE(0x32);
  build.writeUInt32LE(24, 4);
  build.writeUInt32LE(platform, 8);
  commands.push(build);
  for (const name of rpaths) {
    const command = Buffer.alloc(Math.ceil((12 + Buffer.byteLength(name) + 1) / 8) * 8);
    command.writeUInt32LE(0x8000001c);
    command.writeUInt32LE(command.length, 4);
    command.writeUInt32LE(12, 8);
    command.write(name, 12);
    commands.push(command);
  }
  for (const name of dependencies) {
    const command = Buffer.alloc(Math.ceil((24 + Buffer.byteLength(name) + 1) / 8) * 8);
    command.writeUInt32LE(0xc);
    command.writeUInt32LE(command.length, 4);
    command.writeUInt32LE(24, 8);
    command.write(name, 24);
    commands.push(command);
  }
  const header = Buffer.alloc(32);
  header.writeUInt32LE(0xfeedfacf);
  header.writeUInt32LE(cpu, 4);
  header.writeUInt32LE(6, 12);
  header.writeUInt32LE(commands.length, 16);
  header.writeUInt32LE(commands.reduce((sum, c) => sum + c.length, 0), 20);
  return Buffer.concat([header, ...commands]);
}

function universalArm64Image(bytes, { includeSimulator = false } = {}) {
  const slices = includeSimulator ? [image([], { cpu: 0x1000007, platform: 7 }), bytes] : [bytes];
  const headerSize = 8 + slices.length * 20;
  let offset = headerSize;
  const header = Buffer.alloc(headerSize);
  header.writeUInt32BE(0xcafebabe, 0);
  header.writeUInt32BE(slices.length, 4);
  for (let index = 0; index < slices.length; index += 1) {
    const entry = 8 + index * 20;
    const slice = slices[index];
    header.writeUInt32BE(slice.readUInt32LE(4), entry);
    header.writeUInt32BE(6, entry + 4);
    header.writeUInt32BE(offset, entry + 8);
    header.writeUInt32BE(slice.length, entry + 12);
    header.writeUInt32BE(0, entry + 16);
    offset += slice.length;
  }
  return Buffer.concat([header, ...slices]);
}

function bundle(t) {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-native-'));
  t.after(() => fs.rmSync(app, { recursive: true, force: true }));
  const write = (name, bytes) => {
    const file = path.join(app, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  };
  write('Frameworks/DCUniBase.framework/DCUniBase', image());
  return { app, write };
}

test('a strongly linked framework missing from the App is rejected (127 regression)', t => {
  const { app, write } = bundle(t);
  write('HBuilder', image(['@rpath/DCUniBase.framework/DCUniBase', '@rpath/DCloudUTSExtAPI.framework/DCloudUTSExtAPI']));
  assert.throws(() => validateNativeBundle(app), /missing.*DCloudUTSExtAPI/);
});

test('a complete device dependency chain passes and a missing transitive library fails', t => {
  const { app, write } = bundle(t);
  write('HBuilder', image(['@rpath/DCloudUTSExtAPI.framework/DCloudUTSExtAPI']));
  write('Frameworks/DCloudUTSExtAPI.framework/DCloudUTSExtAPI', image(['@rpath/DCloudUTSFoundation.framework/DCloudUTSFoundation']));
  assert.throws(() => validateNativeBundle(app), /missing.*DCloudUTSFoundation/);
  write('Frameworks/DCloudUTSFoundation.framework/DCloudUTSFoundation', image(['@rpath/DCUniBase.framework/DCUniBase']));
  assert.equal(validateNativeBundle(app).binaries.length, 4);
});

test('arm64 simulator and x86_64 binaries are rejected even when the files exist', t => {
  const { app, write } = bundle(t);
  write('HBuilder', image());
  write('Frameworks/DCUniBase.framework/DCUniBase', image([], { platform: 7 }));
  assert.throws(() => validateNativeBundle(app), /not an iOS device binary/);
  write('Frameworks/DCUniBase.framework/DCUniBase', image([], { cpu: 0x1000007 }));
  assert.throws(() => validateNativeBundle(app), /non-arm64/);
});

test('a universal framework with an arm64 device slice is accepted', t => {
  const { app, write } = bundle(t);
  write('Frameworks/DCUniBase.framework/DCUniBase', universalArm64Image(image(), { includeSimulator: true }));
  write('HBuilder', image(['@rpath/DCUniBase.framework/DCUniBase']));
  assert.equal(validateNativeBundle(app).binaries.length, 2);
});

test('malformed native load commands fail instead of accepting an incomplete scan', t => {
  const { app, write } = bundle(t);
  const invalid = image();
  invalid.writeUInt32LE(1000, 36);
  write('HBuilder', invalid);
  assert.throws(() => validateNativeBundle(app), /invalid load command/);
});

test('a library on disk without a dyld runtime search path is rejected', t => {
  const { app, write } = bundle(t);
  write('HBuilder', image(['@rpath/DCUniBase.framework/DCUniBase'], { rpaths: [] }));
  assert.throws(() => validateNativeBundle(app), /missing.*DCUniBase/);
});

test('unknown strongly linked Swift libraries cannot bypass the missing-library check', t => {
  const { app, write } = bundle(t);
  write('HBuilder', image(['@rpath/libswiftMissingTestRuntime.dylib']));
  assert.throws(() => validateNativeBundle(app), /missing.*libswiftMissingTestRuntime/);
});

test('transitive libraries inherit their loading ancestor runpaths', t => {
  const { app, write } = bundle(t);
  write('HBuilder', image(['@rpath/A.framework/A']));
  write('Frameworks/A.framework/A', image(['@rpath/B.framework/B'], { rpaths: ['@loader_path/../Extras'] }));
  write('Frameworks/B.framework/B', image(['@rpath/C.framework/C'], { rpaths: [] }));
  write('Frameworks/Extras/C.framework/C', image());
  assert.equal(validateNativeBundle(app).binaries.length, 5);
});
