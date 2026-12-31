import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function readArm64ImageBytes(file) {
  return selectArm64Slice(file, fs.readFileSync(file));
}

export function readImage(file) {
  const bytes = readArm64ImageBytes(file);
  if (bytes.length < 32 || bytes.readUInt32LE(0) !== 0xfeedfacf) {
    throw new Error(`expected arm64 Mach-O (thin or universal): ${file}`);
  }
  if (bytes.readUInt32LE(4) !== 0x100000c) throw new Error(`non-arm64 binary: ${file}`);
  const dependencies = [];
  const rpaths = [];
  let platform;
  let offset = 32;
  const end = 32 + bytes.readUInt32LE(20);
  if (end > bytes.length) throw new Error(`truncated Mach-O: ${file}`);
  for (let i = 0; i < bytes.readUInt32LE(16); i++) {
    if (offset + 8 > end) throw new Error(`truncated load command: ${file}`);
    const command = bytes.readUInt32LE(offset);
    const size = bytes.readUInt32LE(offset + 4);
    if (size < 8 || offset + size > end) throw new Error(`invalid load command: ${file}`);
    if (command === 0x32) {
      if (size < 24) throw new Error(`invalid build version: ${file}`);
      platform = bytes.readUInt32LE(offset + 8);
    } else if (command === 0x25 && platform === undefined) {
      platform = 2; // LC_VERSION_MIN_IPHONEOS (older iOS frameworks)
    }
    if (command === 0x8000001c) {
      if (size < 12) throw new Error(`invalid rpath command: ${file}`);
      const start = offset + bytes.readUInt32LE(offset + 8);
      const zero = bytes.indexOf(0, start);
      if (start < offset + 12 || start >= offset + size || zero < start || zero >= offset + size) {
        throw new Error(`invalid rpath name: ${file}`);
      }
      rpaths.push(bytes.toString('utf8', start, zero));
    }
    if ([0xc, 0x80000018, 0x8000001f, 0x20, 0x80000023].includes(command)) {
      if (size < 24) throw new Error(`invalid dylib command: ${file}`);
      const start = offset + bytes.readUInt32LE(offset + 8);
      const zero = bytes.indexOf(0, start);
      if (start < offset + 24 || start >= offset + size || zero < start || zero >= offset + size) {
        throw new Error(`invalid dylib name: ${file}`);
      }
      dependencies.push({ name: bytes.toString('utf8', start, zero), weak: command === 0x80000018 });
    }
    offset += size;
  }
  if (offset !== end) throw new Error(`inconsistent load command count: ${file}`);
  if (platform !== 2) throw new Error(`not an iOS device binary (platform=${platform}): ${file}`);
  return { dependencies, rpaths };
}

function selectArm64Slice(file, bytes) {
  if (bytes.length < 4) throw new Error(`expected arm64 Mach-O (thin or universal): ${file}`);
  const magic = bytes.readUInt32BE(0);
  const fat32 = magic === 0xcafebabe || magic === 0xbebafeca;
  const fat64 = magic === 0xcafebabf || magic === 0xbfbafeca;
  if (!fat32 && !fat64) return bytes;

  const littleEndian = magic === 0xbebafeca || magic === 0xbfbafeca;
  const read32 = (offset) => littleEndian ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset);
  const read64 = (offset) => littleEndian ? bytes.readBigUInt64LE(offset) : bytes.readBigUInt64BE(offset);
  if (bytes.length < 8) throw new Error(`truncated universal Mach-O: ${file}`);
  const count = read32(4);
  const entrySize = fat64 ? 32 : 20;
  const tableEnd = 8 + count * entrySize;
  if (!Number.isSafeInteger(tableEnd) || tableEnd > bytes.length) {
    throw new Error(`truncated universal Mach-O: ${file}`);
  }

  let firstArm64;
  for (let index = 0; index < count; index += 1) {
    const entry = 8 + index * entrySize;
    const cpuType = read32(entry);
    if (cpuType !== 0x100000c) continue;
    const offset = fat64 ? read64(entry + 8) : BigInt(read32(entry + 8));
    const size = fat64 ? read64(entry + 16) : BigInt(read32(entry + 12));
    const end = offset + size;
    if (offset > BigInt(bytes.length) || end > BigInt(bytes.length) || end < offset) {
      throw new Error(`invalid arm64 slice bounds: ${file}`);
    }
    const slice = bytes.subarray(Number(offset), Number(end));
    firstArm64 ??= slice;
    if (isDeviceArm64Slice(slice)) return slice;
  }

  if (firstArm64) return firstArm64;
  throw new Error(`non-arm64 binary: ${file}`);
}

function isDeviceArm64Slice(bytes) {
  if (bytes.length < 32 || bytes.readUInt32LE(0) !== 0xfeedfacf || bytes.readUInt32LE(4) !== 0x100000c) return false;
  const end = 32 + bytes.readUInt32LE(20);
  if (end > bytes.length) return false;
  let platform;
  let offset = 32;
  for (let index = 0; index < bytes.readUInt32LE(16); index += 1) {
    if (offset + 8 > end) return false;
    const command = bytes.readUInt32LE(offset);
    const size = bytes.readUInt32LE(offset + 4);
    if (size < 8 || offset + size > end) return false;
    if (command === 0x32 && size >= 24) platform = bytes.readUInt32LE(offset + 8);
    else if (command === 0x25 && platform === undefined) platform = 2;
    offset += size;
  }
  return offset === end && platform === 2;
}

export function validateNativeBundle(app, executable = 'HBuilder') {
  app = fs.realpathSync(app);
  if (path.basename(executable) !== executable) throw new Error('invalid App executable name');
  const main = path.join(app, executable);
  const queue = [{ file: main, inherited: [] }];
  const expand = (name, file) => name.replace(/^@loader_path(?=\/|$)/, path.dirname(file)).replace(/^@executable_path(?=\/|$)/, app);
  const frameworks = path.join(app, 'Frameworks');
  if (fs.existsSync(frameworks)) {
    for (const entry of fs.readdirSync(frameworks, { withFileTypes: true })) {
      if (entry.name.endsWith('.framework')) queue.push({ file: path.join(frameworks, entry.name, entry.name.slice(0, -10)), inherited: [] });
      else if (entry.name.endsWith('.dylib')) queue.push({ file: path.join(frameworks, entry.name), inherited: [] });
    }
  }
  const checked = new Set();
  const dependencies = [];
  while (queue.length) {
    const { file, inherited } = queue.shift();
    if (checked.has(file)) continue;
    const image = readImage(file);
    checked.add(file);
    const search = [...image.rpaths.map(name => expand(name, file)), ...inherited];
    // Root libraries inspected independently still inherit the App's runpaths.
    if (file === main) {
      for (const pending of queue) pending.inherited = search;
    }
    for (const { name, weak } of image.dependencies) {
      if (name.startsWith('/System/Library/') || name.startsWith('/usr/lib/')) continue;
      let dependency;
      if (name.startsWith('@rpath/')) {
        const candidates = search.filter(root => path.isAbsolute(root)).map(root => path.resolve(root, name.slice(7)));
        dependency = candidates.find(candidate => fs.existsSync(candidate));
        if (!dependency) {
          if (weak) continue;
          throw new Error(`missing ${name} on dyld runpaths required by ${path.relative(app, file)}`);
        }
      }
      else if (name.startsWith('@loader_path/')) dependency = path.resolve(path.dirname(file), name.slice(13));
      else if (name.startsWith('@executable_path/')) dependency = path.resolve(app, name.slice(17));
      else throw new Error(`unsupported dependency ${name} from ${file}`);
      const relative = path.relative(app, dependency);
      if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`dependency escapes App: ${name}`);
      if (!fs.existsSync(dependency)) {
        if (weak) continue;
        throw new Error(`missing ${name} required by ${path.relative(app, file)}`);
      }
      dependencies.push({ from: path.relative(app, file), library: name });
      queue.unshift({ file: dependency, inherited: search });
    }
  }
  return { binaries: [...checked].map(file => path.relative(app, file)), dependencies };
}

export function validateIpa(ipa) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-ipa-'));
  try {
    if (process.platform === 'win32') execFileSync('tar.exe', ['-xf', path.resolve(ipa), '-C', temp]);
    else execFileSync('unzip', ['-q', path.resolve(ipa), '-d', temp]);
    return validateNativeBundle(path.join(temp, 'Payload/HBuilder.app'));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const target = process.argv[2];
    if (!target) throw new Error('usage: node validate-native-bundle.mjs <App.app|file.ipa>');
    if (target === '--image') {
      readImage(process.argv[3]);
      console.log(`iOS arm64 image verified: ${path.basename(process.argv[3])}`);
    } else {
    const report = fs.statSync(target).isDirectory() ? validateNativeBundle(target, process.argv[3]) : validateIpa(target);
    console.log(JSON.stringify(report, null, 2));
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
