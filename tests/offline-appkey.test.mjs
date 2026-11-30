import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAppKey, validateArtifactAppKey } from '../scripts/configure-appkey.mjs';

test('offline AppKey rejects the SDK placeholder and never echoes rejected credentials', () => {
  for (const value of [undefined, '', '请填写开发者中心申请的AppKey', 'YOUR_APPKEY_HERE', 'a'.repeat(32) + '\n', 'test secret with spaces']) {
    assert.throws(() => validateAppKey(value), error => {
      assert.equal(error.message, 'missing or invalid offline DCloud AppKey');
      return true;
    });
  }
  const key = '1234567890abcdef'.repeat(2);
  assert.doesNotThrow(() => validateAppKey(key));
  assert.throws(() => validateAppKey(key, 'abcdef1234567890'.repeat(2)), /does not match/);
  assert.doesNotThrow(() => validateAppKey(key, key));
});

test('artifact verification requires the configured AppKey before comparing the bundle', () => {
  const key = '1234567890abcdef'.repeat(2);
  assert.throws(() => validateArtifactAppKey(key, undefined), /missing or invalid/);
  assert.throws(() => validateArtifactAppKey(key, ''), /missing or invalid/);
  assert.throws(() => validateArtifactAppKey(key, 'abcdef1234567890'.repeat(2)), /does not match/);
  assert.doesNotThrow(() => validateArtifactAppKey(key, key));
});
