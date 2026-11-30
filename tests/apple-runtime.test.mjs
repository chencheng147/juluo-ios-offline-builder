import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAppleRuntime } from '../scripts/validate-apple-runtime.mjs';

test('Apple login requires its native class, feature registration and both signing grants', () => {
  const binary = 'Contents of (__DATA_CONST,__objc_classlist) section\n0000000100004000 0x100006000\n    data 0x100008000\n        name 0x100009000 PGAppleOauth\nContents of (__TEXT,__objc_methname) section\n';
  const features = { OAuth: { extend: { apple: 'PGAppleOauth' } } };
  const signed = { 'com.apple.developer.applesignin': ['Default'] };
  const profile = signed;
  validateAppleRuntime(binary, features, signed, profile);
  assert.throws(() => validateAppleRuntime('no apple class', features, signed, profile), /native class/);
  assert.throws(() => validateAppleRuntime('Contents of (__TEXT,__cstring) section\n    name 0x100009000 PGAppleOauth\n', features, signed, profile), /native class/);
  assert.throws(() => validateAppleRuntime(binary, {}, signed, profile), /feature registration/);
  assert.throws(() => validateAppleRuntime(binary, features, {}, profile), /signed entitlement/);
  assert.throws(() => validateAppleRuntime(binary, features, signed, {}), /provisioning profile/);
});
