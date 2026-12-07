import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeManifestPlist, validateManifestPlist, mergeDisplayNames, validateDisplayNames } from '../scripts/configure-manifest-plist.mjs';

test('album privacy is required for Gallery while camera access remains unsupported',()=>{
  const manifest={name:'聚落','app-plus':{modules:{Gallery:{}},distribute:{ios:{privacyDescription:{NSPhotoLibraryUsageDescription:'选择图片用于活动介绍或群聊发送。'}}}}};
  const result=mergeManifestPlist({CFBundleIdentifier:'com.juluo.app'},manifest);
  assert.equal(result.NSPhotoLibraryUsageDescription,'选择图片用于活动介绍或群聊发送。');
  validateManifestPlist(result,manifest);
  assert.throws(()=>mergeManifestPlist({}, {name:'聚落','app-plus':{modules:{Gallery:{}}}}),/privacy/);
  assert.equal(result.NSCameraUsageDescription,undefined);
});

test('native location privacy preserves the existing manifest text and refuses missing artifact text', () => {
  const text = '用于根据你选择的位置寻找附近的活动和参与者。';
  const manifest = { name: '聚落', 'app-plus': { modules: { Geolocation: {} }, distribute: { ios: { privacyDescription: { NSLocationWhenInUseUsageDescription: text } } } } };
  const host = { CFBundleIdentifier: 'com.juluo.app', NSLocationWhenInUseUsageDescription: '' };
  const merged = mergeManifestPlist(host, manifest);
  assert.equal(merged.NSLocationWhenInUseUsageDescription, text);
  assert.equal(host.NSLocationWhenInUseUsageDescription, '');
  assert.equal(merged.CFBundleIdentifier, host.CFBundleIdentifier);
  validateManifestPlist(merged, manifest);
  assert.throws(() => validateManifestPlist(host, manifest), /privacy/);
  const empty = structuredClone(manifest);
  empty['app-plus'].distribute.ios.privacyDescription.NSLocationWhenInUseUsageDescription = ' ';
  assert.throws(() => mergeManifestPlist(host, empty), /privacy/);
  assert.throws(() => mergeManifestPlist(host, { 'app-plus': { modules: { Geolocation: {} } } }), /privacy/);
  const unsupported = structuredClone(manifest);
  unsupported['app-plus'].distribute.ios.privacyDescription.NSCameraUsageDescription = 'camera';
  assert.throws(() => mergeManifestPlist(host, unsupported), /unsupported/);
});

test('app display names follow the manifest while preserving the existing application identifier', () => {
  const manifest = { name: '聚落', 'app-plus': { modules: {} } };
  const host = { CFBundleDisplayName: 'HelloH5', CFBundleName: 'HBuilder', CFBundleIdentifier: 'com.juluo.app', CFBundleExecutable: 'HBuilder' };
  const merged = mergeManifestPlist(host, manifest);
  assert.equal(merged.CFBundleDisplayName, '聚落');
  assert.equal(merged.CFBundleName, '聚落');
  assert.equal(merged.CFBundleIdentifier, host.CFBundleIdentifier);
  assert.equal(merged.CFBundleExecutable, host.CFBundleExecutable);
  validateManifestPlist(merged, manifest);
  assert.throws(() => validateManifestPlist(host, manifest), /display name/);
  const localized = { CFBundleDisplayName: 'HBuilder Hello', NSLocationWhenInUseUsageDescription: 'existing text' };
  assert.throws(() => validateDisplayNames(localized, manifest), /display name/);
  const updated = mergeDisplayNames(localized, manifest);
  validateDisplayNames(updated, manifest);
  assert.equal(updated.NSLocationWhenInUseUsageDescription, localized.NSLocationWhenInUseUsageDescription);
});
