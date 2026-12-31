import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readArm64ImageBytes, readImage } from './validate-native-bundle.mjs';

const baseline = JSON.parse(fs.readFileSync(new URL('../runtime-baseline.json', import.meta.url), 'utf8'));

function validateResources(resources) {
  const manifest = JSON.parse(fs.readFileSync(path.join(resources, 'manifest.json'), 'utf8'));
  const compiler = manifest.plus?.['uni-app']?.compilerVersion;
  if (compiler !== baseline.runtimeVersion) {
    throw new Error(`resource compiler ${compiler ?? 'missing'} does not match native runtime ${baseline.runtimeVersion}`);
  }
  if (manifest.plus?.compatible?.ignoreVersion) throw new Error('ignoreVersion must not suppress compiler/runtime checks');
  const service = fs.readFileSync(path.join(resources, 'app-config-service.js'), 'utf8');
  const versions = [...service.matchAll(/"compilerVersion"\s*:\s*"([^"]+)"/g)].map(match => match[1]);
  if (versions.length !== 1 || versions[0] !== compiler) throw new Error('app-config-service compiler version is missing or differs from manifest');
}

function validateRuntime(app) {
  for (const [name, expected] of Object.entries(baseline.frameworkUuids)) {
    const file = path.join(app, 'Frameworks', `${name}.framework`, name);
    readImage(file); // Validate architecture, platform and load-command bounds first.
    // UUIDs must be read from the same arm64 device slice that readImage
    // validated. FAT32/FAT64 headers are not Mach-O load-command headers.
    const bytes = readArm64ImageBytes(file);
    const uuids = [];
    let offset = 32;
    for (let i = 0; i < bytes.readUInt32LE(16); i++) {
      const command = bytes.readUInt32LE(offset);
      const size = bytes.readUInt32LE(offset + 4);
      if (command === 0x1b) {
        if (size !== 24) throw new Error(`invalid UUID command in ${name}`);
        uuids.push(bytes.subarray(offset + 8, offset + 24).toString('hex'));
      }
      offset += size;
    }
    const actual = uuids.length === 1 ? uuids[0] : uuids.join(',') || 'missing';
    if (actual !== expected) {
      throw new Error(`unregistered native runtime library: ${name}; expected UUID ${expected}, got ${actual}; verify SDK before updating baseline`);
    }
  }
}

function validatePackage(file) {
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const required = ['uni-app', 'uni-app-plus', 'uni-components', 'uni-h5', 'uni-mp-weixin', 'uni-cli-shared', 'vite-plugin-uni'].map(name => `@dcloudio/${name}`);
  const dependencies = { ...pkg.dependencies, ...pkg.devDependencies };
  for (const name of required) {
    if (dependencies[name] !== baseline.cliVersion) throw new Error(`compiler package ${name} must be locked to ${baseline.cliVersion}`);
  }
  for (const [name, version] of Object.entries(dependencies)) {
    if (name.startsWith('@dcloudio/') && name !== '@dcloudio/types' && version !== baseline.cliVersion) throw new Error(`mixed DCloud compiler package: ${name}`);
  }
}

async function validateSdk(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  if (hash.digest('hex') !== baseline.sdkArchiveSha256) throw new Error('SDK archive does not match the registered runtime baseline');
}

try {
  const args = process.argv.slice(2);
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (!['--resources', '--app', '--package', '--sdk-zip'].includes(key) || !args[i + 1] || args[i + 1].startsWith('--') || options[key]) throw new Error('usage: validate-compiler-runtime.mjs [--resources <www>] [--app <App.app>] [--package <package.json>] [--sdk-zip <SDK.zip>]');
    options[key] = args[i + 1];
  }
  if (Object.keys(options).length === 0) throw new Error('at least one version check is required');
  if (options['--package']) validatePackage(options['--package']);
  if (options['--sdk-zip']) await validateSdk(options['--sdk-zip']);
  if (options['--app']) validateRuntime(options['--app']);
  if (options['--resources']) validateResources(options['--resources']);
  console.log(`compiler/runtime verified: ${baseline.runtimeVersion}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
