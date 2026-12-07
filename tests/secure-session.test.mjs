import assert from 'node:assert/strict';
import test from 'node:test';
import {validateSecureSessionRuntime} from '../scripts/validate-secure-session.mjs';

test('secure session release gate requires a defined native class, registration and Keychain symbols',()=>{
 const metadata='Contents of (__DATA_CONST,__objc_classlist) section\n        name 0x100009000 JLSecureSessionModule\nContents of (__TEXT,__objc_methname) section\n';
 const info={dcloud_uniplugins:[{plugins:[{type:'module',name:'Juluo-SecureSession',class:'JLSecureSessionModule'}]}]};
 const symbols='                 U _SecItemCopyMatching\n                 U _SecItemUpdate\n                 U _SecItemAdd\n                 U _kSecAttrAccessibleWhenUnlockedThisDeviceOnly\n';
 const js='uni.requireNativePlugin("Juluo-SecureSession")';
 validateSecureSessionRuntime(metadata,info,symbols,js);
 assert.throws(()=>validateSecureSessionRuntime('',info,symbols,js),/native class/);
 assert.throws(()=>validateSecureSessionRuntime('Contents of (__TEXT,__cstring) section\n        name 0x100009000 JLSecureSessionModule\n',info,symbols,js),/native class/);
 assert.throws(()=>validateSecureSessionRuntime(metadata,{},symbols,js),/registration/);
 assert.throws(()=>validateSecureSessionRuntime(metadata,info,'',js),/Keychain/);
 assert.throws(()=>validateSecureSessionRuntime(metadata,info,symbols,''),/resource/);
});
