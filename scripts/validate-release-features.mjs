import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// Run the actual compiled navigation expression with only the Vue ref and route
// boundaries supplied. Never execute the App bootstrap. Unknown shapes fail closed.
const resources = process.argv[2];
assert.ok(resources, 'usage: validate-release-features.mjs <app resources>');
const source = fs.readFileSync(path.join(resources, 'app-service.js'), 'utf8');
const proof = JSON.parse(fs.readFileSync(path.join(resources, 'release-features.json'), 'utf8'));
assert.equal(proof.serviceSha256, createHash('sha256').update(source).digest('hex'), 'release proof does not match app-service.js');
assert.deepEqual(proof.prototypes, { nearby: false, im: false }, 'prototype mode must be disabled');
assert.deepEqual(proof.mockSources, { nearby: 0, im: 0, entry: 0 }, 'Mock source code must not be rendered in the release');
const component = source.indexOf('__name:"AppBottomNav"');
assert.ok(component >= 0, 'compiled bottom navigation is missing');
const setup = source.slice(component, component + 5000);
const expression = setup.match(/\.computed\(\(\)=>([\s\S]*?)\);/)?.[1];
assert.ok(expression, 'compiled nearby navigation expression could not be located');
const baseName = expression.match(/\b([\w$]+)\[0\]/)?.[1];
assert.ok(baseName, 'compiled full navigation array is missing');
const functions = new Map([...source.matchAll(/function ([\w$]+)\(\)\{return([^{}]+)\}/g)]
  .map(match => [match[1], match[0]]));
const declarations = new Map();
function include(name) {
  if (declarations.has(name)) return;
  const declaration = functions.get(name);
  assert.ok(declaration, `unknown compiled feature dependency: ${name}`);
  declarations.set(name, declaration);
  for (const match of declaration.slice(declaration.indexOf('{')).matchAll(/\b([\w$]+)\(\)/g)) include(match[1]);
}
for (const match of expression.matchAll(/\b([\w$]+)\(\)/g)) include(match[1]);
const refs = [...new Set([...expression.matchAll(/\b([\w$]+)\.value/g)].map(match => match[1]))];
assert.equal(refs.length, 1, 'runtime availability ref is missing or ambiguous');
const routes = [...new Set([...expression.matchAll(/url:([\w$]+)\.nearby/g)].map(match => match[1]))];
assert.equal(routes.length, 1, 'nearby route is missing or ambiguous');
const emptyEnvs = [...source.matchAll(/\bvar ([\w$]+)=\{\};/g)].map(match => match[0]);
const code = `${emptyEnvs.join('\n')}\n${[...declarations.values()].join('\n')}\n(${expression})`;
for (const availability of [null, true, false]) {
  const sandbox = {
    [baseName]: [{ key: 'home' }, { key: 'messages' }, { key: 'customizations' }],
    [refs[0]]: { value: availability },
    [routes[0]]: { nearby: '/pages/nearby/index' },
  };
  const items = vm.runInNewContext(code, sandbox, { timeout: 1000 });
  const expected = availability === false
    ? ['home', 'messages', 'customizations']
    : ['home', 'nearby', 'messages', 'customizations'];
  assert.deepEqual(Array.from(items, item => item.key), expected, `official nearby navigation is wrong for server availability ${availability}`);
}
console.log('Compiled navigation verified: nearby visible by default; server shutdown respected');
