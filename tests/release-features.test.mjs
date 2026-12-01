import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../scripts/validate-release-features.mjs', import.meta.url));

test('release packaging exercises compiled tab visibility and respects server shutdown', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-features-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (nearby, mockRenderedLength = 0, prototype = false) => {
    fs.writeFileSync(path.join(dir, 'app-service.js'), `
      function delivery(){return ${nearby}}
      const nav=Vue.defineComponent({__name:"AppBottomNav",setup(){
        const items=Vue.computed(()=>delivery()&&available.value!==false?[base[0],{key:"nearby",url:routes.nearby},base[1],base[2]]:base);
      }});
    `);
    fs.writeFileSync(path.join(dir, 'release-features.json'), JSON.stringify({
      serviceSha256: createHash('sha256').update(fs.readFileSync(path.join(dir, 'app-service.js'))).digest('hex'),
      prototypes: { nearby: prototype, im: false },
      mockSources: { nearby: mockRenderedLength, im: 0, entry: 0 },
    }));
    return spawnSync(process.execPath, [cli, dir], { encoding: 'utf8' });
  };
  const rejected = run(false);
  assert.notEqual(rejected.status, 0, 'hidden official tab must block packaging');
  assert.match(rejected.stderr, /official nearby navigation is wrong/);
  const accepted = run(true);
  assert.equal(accepted.status, 0, accepted.stderr);
  const mock = run(true, 100);
  assert.notEqual(mock.status, 0, 'rendered Mock source must block release packaging');
  assert.notEqual(run(true, 0, true).status, 0, 'prototype mode must block release packaging');
  run(true);
  fs.appendFileSync(path.join(dir, 'app-service.js'), '\n// modified after build');
  const stale = spawnSync(process.execPath, [cli, dir], { encoding: 'utf8' });
  assert.notEqual(stale.status, 0, 'stale build evidence must block packaging');
  assert.match(stale.stderr, /proof does not match/);
});
