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

function readUuid(file, name) {
  readImage(file); // Validate architecture, platform and load-command bounds first.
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
  if (uuids.length !== 1) throw new Error(`runtime library ${name} must contain exactly one UUID`);
  return uuids[0];
}

function findFrameworkBinary(root, name) {
  const direct = path.join(root, `${name}.framework`, name);
  if (fs.existsSync(direct)) return direct;
  const matches = [];
  const visited = new Set();
  function visit(dir) {
    const realDir = fs.realpathSync(dir);
    if (visited.has(realDir)) return;
    visited.add(realDir);
    for (const entry of fs.readdirSync(realDir, { withFileTypes: true })) {
      const candidate = path.join(dir, entry.name);
      const isDirectory = entry.isDirectory() || (entry.isSymbolicLink() && fs.statSync(candidate).isDirectory());
      if (isDirectory) visit(candidate);
      else if (entry.name === name && path.basename(path.dirname(candidate)) === `${name}.framework`) matches.push(candidate);
    }
  }
  visit(root);
  const uniqueMatches = [...new Set(matches.map(file => fs.realpathSync(file)))];
  const validMatches = [];
  const errors = [];
  for (const file of uniqueMatches) {
    try {
      readUuid(file, name);
      validMatches.push(file);
    } catch (error) {
      errors.push(error);
    }
  }
  if (validMatches.length === 1) return validMatches[0];
  if (validMatches.length === 0 && errors.length > 0) throw errors[0];
  throw new Error(`could not resolve a unique iOS device ${name}.framework under ${root}`);
}

function frameworkUuidsFromDirectory(root) {
  return Object.fromEntries(['DCUniBase', 'DCloudUTSExtAPI', 'DCloudUTSFoundation'].map(name => {
    const file = findFrameworkBinary(root, name);
    return [name, readUuid(file, name)];
  }));
}

function validateRuntime(app, frameworkDir) {
  const expectedUuids = frameworkDir ? frameworkUuidsFromDirectory(frameworkDir) : baseline.frameworkUuids;
  const source = frameworkDir ? `offline SDK at ${frameworkDir}` : 'registered production runtime baseline';
  for (const [name, expected] of Object.entries(expectedUuids)) {
    const file = path.join(app, 'Frameworks', `${name}.framework`, name);
    const actual = readUuid(file, name);
    if (actual !== expected) {
      throw new Error(`unregistered native runtime library: ${name}; expected UUID ${expected} from ${source}, got ${actual}`);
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
    if (!['--resources', '--app', '--framework-dir', '--package', '--sdk-zip'].includes(key) || !args[i + 1] || args[i + 1].startsWith('--') || options[key]) throw new Error('usage: validate-compiler-runtime.mjs [--resources <www>] [--app <App.app>] [--framework-dir <SDK framework directory>] [--package <package.json>] [--sdk-zip <SDK.zip>]');
    options[key] = args[i + 1];
  }
  if (Object.keys(options).length === 0) throw new Error('at least one version check is required');
  if (options['--package']) validatePackage(options['--package']);
  if (options['--sdk-zip']) await validateSdk(options['--sdk-zip']);
  if (options['--framework-dir'] && !options['--app']) throw new Error('--framework-dir requires --app');
  if (options['--app']) validateRuntime(options['--app'], options['--framework-dir']);
  if (options['--resources']) validateResources(options['--resources']);
  console.log(`compiler/runtime verified: ${baseline.runtimeVersion}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
