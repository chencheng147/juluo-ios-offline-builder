import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {randomBytes,createCipheriv} from 'node:crypto';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('../scripts/decrypt-base.mjs', import.meta.url));
test('encrypted base is authenticated and no file is emitted for a wrong key',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'android-base-'));
 try {
  const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  const payload=Buffer.concat([cipher.update(Buffer.from('base APK fixture')),cipher.final()]);
  fs.writeFileSync(path.join(dir,'input.enc'),Buffer.concat([iv,cipher.getAuthTag(),payload]));
  const args=[script,path.join(dir,'input.enc'),path.join(dir,'out.apk')];
  const bad=spawnSync(process.execPath,args,{encoding:'utf8',env:{...process.env,ANDROID_BASE_APK_KEY:randomBytes(32).toString('hex')}});
  assert.equal(bad.status,2);assert.equal(fs.existsSync(path.join(dir,'out.apk')),false);
  const good=spawnSync(process.execPath,args,{encoding:'utf8',env:{...process.env,ANDROID_BASE_APK_KEY:key.toString('hex')}});
  assert.equal(good.status,0,good.stderr);assert.equal(fs.readFileSync(path.join(dir,'out.apk'),'utf8'),'base APK fixture');
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
