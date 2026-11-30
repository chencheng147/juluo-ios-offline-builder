import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = fileURLToPath(new URL('../scripts/configure-launch-screen.py', import.meta.url));
const logo = [
  '../../../apps/mobile/src/static/brand/juluo-logo-v4-256.png',
  '../src/apps/mobile/src/static/brand/juluo-logo-v4-256.png',
].map(relative => fileURLToPath(new URL(relative, import.meta.url))).find(candidate => fs.existsSync(candidate));
const python = process.platform === 'win32' ? 'python' : 'python3';

test('native launch assembly replaces every sample variant and localization with the approved brand', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-launch-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const app = path.join(temp, 'HBuilder-Hello');
  fs.mkdirSync(path.join(app, 'Base.lproj'), { recursive: true });
  fs.mkdirSync(path.join(app, 'zh-Hans.lproj'), { recursive: true });
  const manifest = path.join(temp, 'manifest.json');
  fs.writeFileSync(manifest, JSON.stringify({ name: '聚落' }));
  const source = '<document><label text="HBuilder Hello"/><imageView image="dclogo.png"/><resources><image name="dclogo.png"/></resources></document>';
  const variants = ['LaunchScreen.storyboard', 'Base.lproj/LaunchScreen.storyboard', 'LaunchScreenAD.storyboard'];
  for (const name of variants) fs.writeFileSync(path.join(app, name), source);
  const strings = path.join(app, 'zh-Hans.lproj/LaunchScreen.strings');
  fs.writeFileSync(strings, '"lAp-n0-0hk.text" = "${APPNAME}";');
  const run = spawnSync(python, [script, '--configure', temp, manifest, logo], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  for (const name of variants) {
    const result = fs.readFileSync(path.join(app, name), 'utf8');
    assert.match(result, /text="聚落"/);
    assert.match(result, /image="JuluoLaunchLogo.png"/);
    assert.doesNotMatch(result, /HBuilder Hello|dclogo/);
  }
  assert.match(fs.readFileSync(strings, 'utf8'), /"聚落"/);
  assert.deepEqual(fs.readFileSync(path.join(app, 'JuluoLaunchLogo.png')), fs.readFileSync(logo));
});

test('final native app gate rejects sample launch nibs and missing or substituted branding', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-launch-app-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const manifest = path.join(temp, 'manifest.json');
  fs.writeFileSync(manifest, JSON.stringify({ name: '聚落' }));
  // This test supplies the compiled-resource boundary. Real ibtool output is
  // independently checked in the signed macOS archive, not simulated here.
  for (const name of ['LaunchScreen', 'LaunchScreenAD']) {
    const dir = path.join(temp, `${name}.storyboardc`);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'view.nib'), Buffer.from('NIBArchive\0JuluoLaunchLogo.png\0聚落'));
  }
  fs.copyFileSync(logo, path.join(temp, 'JuluoLaunchLogo.png'));
  const plist = path.join(temp, 'Info.plist');
  fs.writeFileSync(plist, '<plist version="1.0"><dict><key>UILaunchStoryboardName</key><string>LaunchScreen</string></dict></plist>');
  const invoke = () => spawnSync(python, [script, '--validate-app', temp, manifest, logo], { encoding: 'utf8' });
  const valid = invoke();
  assert.equal(valid.status, 0, valid.stdout + valid.stderr);
  const originalPlist = fs.readFileSync(plist, 'utf8');
  fs.writeFileSync(plist, originalPlist.replace('<string>LaunchScreen</string>', '<string>SampleScreen</string>'));
  assert.match(invoke().stderr, /launch storyboard selection/);
  fs.writeFileSync(plist, originalPlist);
  const nib = path.join(temp, 'LaunchScreen.storyboardc/view.nib');
  fs.appendFileSync(nib, 'HBuilder Hello');
  const old = invoke();
  assert.notEqual(old.status, 0);
  assert.match(old.stderr, /sample launch/);
  fs.writeFileSync(nib, 'NIBArchive\0JuluoLaunchLogo.png\0聚落');
  fs.writeFileSync(path.join(temp, 'JuluoLaunchLogo.png'), 'sample icon');
  assert.match(invoke().stderr, /launch image/);
  fs.rmSync(path.join(temp, 'JuluoLaunchLogo.png'));
  assert.notEqual(invoke().status, 0);
  fs.copyFileSync(logo, path.join(temp, 'JuluoLaunchLogo.png'));
  fs.rmSync(path.join(temp, 'LaunchScreen.storyboardc'), { recursive: true });
  assert.match(invoke().stderr, /missing compiled launch/);
});

test('launch brand assembly refuses missing templates or approved asset', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-launch-missing-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const manifest = path.join(temp, 'manifest.json');
  fs.writeFileSync(manifest, '{"name":"聚落"}');
  const run = spawnSync(python, [script, '--configure', temp, manifest, logo], { encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /missing native launch storyboard/);
  const missing = spawnSync(python, [script, '--configure', temp, manifest, path.join(temp, 'absent.png')], { encoding: 'utf8' });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /missing launch brand/);
});
