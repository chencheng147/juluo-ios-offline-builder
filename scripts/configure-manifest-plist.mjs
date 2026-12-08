import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import process from 'node:process';
import console from 'node:console';

function privacyDeclarations(manifest) {
  const app = manifest['app-plus'];
  const privacy = app?.distribute?.ios?.privacyDescription ?? {};
  for (const [key, value] of Object.entries(privacy)) {
    if (!['NSLocationWhenInUseUsageDescription','NSPhotoLibraryUsageDescription'].includes(key)) throw new Error(`unsupported native privacy key: ${key}`);
    if (typeof value !== 'string' || !value.trim()) throw new Error('empty native location privacy description');
  }
  if (Object.hasOwn(app?.modules ?? {}, 'Geolocation') && !privacy.NSLocationWhenInUseUsageDescription) {
    throw new Error('missing native location privacy declaration');
  }
  if (Object.hasOwn(app?.modules ?? {}, 'Gallery') && !privacy.NSPhotoLibraryUsageDescription) throw new Error('missing native album privacy declaration');
  // CameraGallery is the SDK's combined implementation of the declared Gallery module.
  // Apple requires this purpose string for its static audio API reference even though
  // our album-only image selection never requests microphone access.
  return Object.hasOwn(app?.modules ?? {}, 'Gallery')
    ? { ...privacy, NSMicrophoneUsageDescription: '相册组件兼容说明：本版本仅选择图片，不会使用麦克风。' }
    : privacy;
}

export function mergeManifestPlist(host, manifest) {
  const retained = Object.fromEntries(Object.entries(host).filter(([key]) => !isPrivacyDeclaration(key)));
  return mergeDisplayNames({ ...retained, ...privacyDeclarations(manifest) }, manifest);
}

function isPrivacyDeclaration(key) {
  return /^NS.*UsageDescription(?:Dictionary| - \d+)?$/.test(key);
}

export function validateManifestPlist(host, manifest) {
  const privacy = privacyDeclarations(manifest);
  for (const key of Object.keys(host)) {
    if (isPrivacyDeclaration(key) && !Object.hasOwn(privacy, key)) throw new Error(`undeclared native privacy description: ${key}`);
  }
  for (const [key, value] of Object.entries(privacy)) {
    if (host[key] !== value) throw new Error('native privacy description differs from application manifest');
  }
  validateDisplayNames(host, manifest);
}

function applicationName(manifest) {
  if (typeof manifest.name !== 'string' || !manifest.name.trim()) throw new Error('missing application display name');
  return manifest.name;
}

export function mergeDisplayNames(host, manifest) {
  const name = applicationName(manifest);
  return { ...host, CFBundleDisplayName: name, CFBundleName: name };
}

export function validateDisplayNames(host, manifest) {
  const name = applicationName(manifest);
  if (host.CFBundleDisplayName !== name || host.CFBundleName !== name) throw new Error('application display name differs from manifest');
}

function localizedPlists(directory) {
  return fs.readdirSync(directory, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && entry.name.endsWith('.lproj'))
    .map(entry => path.join(directory, entry.name, 'InfoPlist.strings')).filter(file => fs.existsSync(file));
}

function readPlist(file) {
  return JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, plistPath, manifestPath] = process.argv.slice(2);
  if (!['--merge', '--validate-json', '--validate-localizations'].includes(mode) || !plistPath || !manifestPath) throw new Error('usage: configure-manifest-plist.mjs --merge|--validate-json|--validate-localizations PLIST_OR_APP MANIFEST');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (mode === '--validate-json') {
    validateManifestPlist(JSON.parse(fs.readFileSync(plistPath, 'utf8')), manifest);
  } else if (mode === '--validate-localizations') {
    for (const file of localizedPlists(plistPath)) validateManifestPlist(readPlist(file), manifest);
  } else {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-manifest-plist-'));
    try {
      const json = path.join(temp, 'Info.json');
      for (const file of [plistPath, ...localizedPlists(path.dirname(plistPath))]) {
        const host = readPlist(file);
        const merged = mergeManifestPlist(host, manifest);
        fs.writeFileSync(json, JSON.stringify(merged));
        execFileSync('plutil', ['-convert', 'xml1', '-o', file, json]);
      }
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
  console.log('Application manifest display name and privacy configuration verified');
}
