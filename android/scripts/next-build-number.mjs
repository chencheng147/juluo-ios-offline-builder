import fs from 'node:fs';
import {pathToFileURL} from 'node:url';

export function nextBuildNumber(baseline,run){
 const base=baseline?.baseVersionCode;
 if(!Number.isSafeInteger(base)||base<1||!Number.isSafeInteger(run)||run<1||base+run>2100000000)throw new Error('BUILD_NUMBER_INVALID');
 return base+run;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [file,run]=process.argv.slice(2);
 console.log(nextBuildNumber(JSON.parse(fs.readFileSync(file,'utf8')),Number(run)));
}
