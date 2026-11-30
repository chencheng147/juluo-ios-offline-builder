import assert from 'node:assert/strict';
import test from 'node:test';
import { mergePluginPlists } from '../scripts/merge-plugin-plists.mjs';

test('offline assembly preserves host settings and installs declared Alipay URL schemes', () => {
  const host = { CFBundleIdentifier: 'com.juluo.app', LSApplicationQueriesSchemes: ['host-app'], CFBundleURLTypes: [{ CFBundleURLSchemes: ['host-callback'] }] };
  const declared = { LSApplicationQueriesSchemes: ['alipays', 'alipay'], CFBundleURLTypes: [{ CFBundleURLName: 'com.quanquan.app.alipay', CFBundleURLSchemes: ['quanquan-alipay-auth'] }] };
  const merged = mergePluginPlists(host, [declared]);
  assert.equal(merged.CFBundleIdentifier, 'com.juluo.app');
  assert.deepEqual(merged.LSApplicationQueriesSchemes, ['host-app', 'alipays', 'alipay']);
  assert.deepEqual(merged.CFBundleURLTypes.flatMap(item => item.CFBundleURLSchemes), ['host-callback', 'quanquan-alipay-auth']);
  assert.deepEqual(mergePluginPlists(merged, [declared]), merged);
});
