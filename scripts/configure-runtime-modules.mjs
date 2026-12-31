import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function configureRuntimeModules(podfile, config, manifest) {
  const app = manifest['app-plus'];
  if (!app?.modules || typeof app.modules !== 'object' || Array.isArray(app.modules)) {
    throw new Error('missing app-plus modules');
  }
  const declared = Object.keys(app.modules);
  for (const name of declared) {
    if (!['Geolocation', 'OAuth', 'Gallery', 'Sqlite'].includes(name)) throw new Error(`unsupported runtime module: ${name}`);
  }
  const providers = Object.keys(app.distribute?.sdkConfigs?.oauth ?? {});
  if (providers.some(name => name !== 'apple')) throw new Error('unsupported OAuth provider');
  const apple = declared.includes('OAuth') && providers.includes('apple');
  if (declared.includes('OAuth') !== apple || (!declared.includes('OAuth') && providers.length)) {
    throw new Error('unsupported OAuth configuration');
  }
  const modules = ['Core', 'File', 'XMLHttpRequest', 'Zip', 'Canvas', 'Sqlite', 'Log'];
  if (declared.includes('Geolocation')) modules.push('Geolocation');
  if (declared.includes('Gallery')) modules.push('CameraGallery');
  if (apple) modules.push('Oauth', 'Oauth-Apple');
  const blocks = [...podfile.matchAll(/^uniapp_subspecs\s*=\s*\[[\s\S]*?\]/gm)];
  if (blocks.length !== 1) throw new Error('expected one uniapp_subspecs block');
  podfile = podfile.replace(blocks[0][0], `uniapp_subspecs = [\n${modules.map(name => `  '${name}',`).join('\n')}\n]`);
  podfile = podfile.replace(/^[ \t]*source\s+['"][^'"\r\n]+['"][^\r\n]*\r?\n?/gm, '');
  podfile = "source 'https://cdn.cocoapods.org/'\n" + podfile;
  if ([...config.matchAll(/\bsign_in_with_apple:\s*(?:false|true)\b/g)].length !== 1) {
    throw new Error('expected one Apple capability setting');
  }
  config = config.replace(/\bsign_in_with_apple:\s*(?:false|true)\b/, `sign_in_with_apple: ${apple}`);
  return { podfile, config };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [project, manifestPath] = process.argv.slice(2);
  if (!project || !manifestPath) throw new Error('usage: configure-runtime-modules.mjs PROJECT MANIFEST');
  const podPath = path.join(project, 'Podfile');
  const configPath = path.join(project, 'uniapp_config.rb');
  const result = configureRuntimeModules(fs.readFileSync(podPath, 'utf8'), fs.readFileSync(configPath, 'utf8'), JSON.parse(fs.readFileSync(manifestPath, 'utf8')));
  fs.writeFileSync(podPath, result.podfile);
  fs.writeFileSync(configPath, result.config);
  console.log('Configured offline runtime modules from application manifest');
}
