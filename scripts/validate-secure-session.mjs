import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

export function validateSecureSessionRuntime(metadata,info,symbols,service){
 let inClassList=false,defined=false;
 for(const line of metadata.split(/\r?\n/)){
  if(line.startsWith('Contents of '))inClassList=/^Contents of \([^,]+,__objc_classlist\) section$/.test(line.trim());
  if(inClassList&&/^\s+name\s+(?:0x)?[0-9a-fA-F]+\s+JLSecureSessionModule\s*$/.test(line))defined=true;
 }
 if(!defined)throw new Error('missing secure session native class');
 if(!info.dcloud_uniplugins?.some(group=>group.plugins?.some(plugin=>plugin.type==='module'&&plugin.name==='Juluo-SecureSession'&&plugin.class==='JLSecureSessionModule')))throw new Error('missing secure session registration');
 for(const symbol of ['SecItemCopyMatching','SecItemUpdate','SecItemAdd','kSecAttrAccessibleWhenUnlockedThisDeviceOnly']){
  if(!new RegExp('\\b_'+symbol+'\\b').test(symbols))throw new Error('missing Keychain symbol: '+symbol);
 }
 if(!service.includes('Juluo-SecureSession'))throw new Error('missing secure session App resource');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [metadata,info,symbols,service]=process.argv.slice(2);
 validateSecureSessionRuntime(fs.readFileSync(metadata,'utf8'),JSON.parse(fs.readFileSync(info,'utf8')),fs.readFileSync(symbols,'utf8'),fs.readFileSync(service,'utf8'));
 console.log('Secure session native class, registration, Keychain linkage and App resource verified');
}
