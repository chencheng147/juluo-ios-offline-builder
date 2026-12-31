import assert from 'node:assert/strict';
import test from 'node:test';
import { configureRuntimeModules } from '../scripts/configure-runtime-modules.mjs';

test('album selection includes the SDK gallery module without enabling unrelated runtime modules',()=>{
  const result=configureRuntimeModules("uniapp_subspecs = [\n  'Core',\n]\n",'sign_in_with_apple: false',{'app-plus':{modules:{Gallery:{}}}});
  assert.match(result.podfile,/'CameraGallery'/);
  assert.doesNotMatch(result.podfile,/'Audio'|'Record'|'Oauth'/);
  assert.match(result.config,/sign_in_with_apple: false/);
});

test('offline runtime accepts the SQLite module and keeps the native SQLite subspec', () => {
  const result = configureRuntimeModules(
    "uniapp_subspecs = [\n  'Core',\n]\n",
    'sign_in_with_apple: false',
    { 'app-plus': { modules: { Sqlite: {} } } },
  );
  assert.match(result.podfile, /'Sqlite'/);
  assert.match(result.podfile, /'Core'/);
  assert.match(result.config, /sign_in_with_apple: false/);
});

test('offline runtime installs manifest location and Apple OAuth with its capability', () => {
  const podfile = "source 'https://github.com/CocoaPods/Specs.git'\nsource 'https://github.com/volcengine/volcengine-specs.git'\nuniapp_subspecs = [\n  'Core',\n  'Audio',\n# 'Oauth-Apple',\n]\ntarget 'HBuilder' do\nend\n";
  const config = 'UNIAPP_PLIST_VALUES = { capabilities: { sign_in_with_apple: false } }.freeze\n';
  const manifest = { 'app-plus': { modules: { Geolocation: {}, OAuth: {} }, distribute: { sdkConfigs: { oauth: { apple: {} } } } } };
  const result = configureRuntimeModules(podfile, config, manifest);
  assert.match(result.podfile, /'Oauth-Apple'/);
  assert.doesNotMatch(result.podfile, /# 'Oauth-Apple'|'Audio'|github\.com/);
  assert.match(result.podfile, /'Geolocation'/);
  assert.match(result.podfile, /source 'https:\/\/cdn\.cocoapods\.org\/'/);
  assert.match(result.config, /sign_in_with_apple: true/);
  assert.deepEqual(configureRuntimeModules(result.podfile, result.config, manifest), result);
  assert.throws(() => configureRuntimeModules(podfile, config, { 'app-plus': { modules: { Unknown: {} } } }), /unsupported/);
  assert.throws(() => configureRuntimeModules('invalid', config, manifest), /subspec/);
});
