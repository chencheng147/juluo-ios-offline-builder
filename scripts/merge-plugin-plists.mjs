import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function mergePluginPlists(host, declarations) {
  const merged = structuredClone(host);
  for (const declaration of declarations) {
    for (const [key, value] of Object.entries(declaration)) {
      if (!['CFBundleURLTypes', 'LSApplicationQueriesSchemes'].includes(key)) {
        throw new Error(`unsupported native plugin plist key: ${key}`);
      }
      if (!Array.isArray(value) || (merged[key] !== undefined && !Array.isArray(merged[key]))) {
        throw new Error(`native plugin plist ${key} must be an array`);
      }
      merged[key] ??= [];
      for (const item of value) {
        if (!merged[key].some(existing => JSON.stringify(existing) === JSON.stringify(item))) merged[key].push(structuredClone(item));
      }
    }
  }
  return merged;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [plist, plugins] = process.argv.slice(2);
  if (!plist || !plugins) throw new Error('usage: merge-plugin-plists.mjs Info.plist nativeplugins');
  const host = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8' }));
  const declarations = fs.readdirSync(plugins, { withFileTypes: true }).filter(entry => entry.isDirectory()).flatMap(entry => {
    const manifest = path.join(plugins, entry.name, 'package.json');
    if (!fs.existsSync(manifest)) return [];
    const settings = JSON.parse(fs.readFileSync(manifest, 'utf8'))._dp_nativeplugin?.ios?.plists;
    return settings ? [settings] : [];
  });
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'juluo-plugin-plist-'));
  try {
    const json = path.join(temp, 'Info.json');
    fs.writeFileSync(json, JSON.stringify(mergePluginPlists(host, declarations)));
    execFileSync('plutil', ['-convert', 'xml1', '-o', plist, json]);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
  console.log(`merged ${declarations.length} native plugin plist declaration(s)`);
}
