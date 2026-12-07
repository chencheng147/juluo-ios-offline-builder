import assert from 'node:assert/strict';
import test from 'node:test';
import {nextBuildNumber} from '../scripts/next-build-number.mjs';

test('Android resource CI increments from the actual full-native baseline',()=>{
 assert.equal(nextBuildNumber({baseVersionCode:100},1),101);
 assert.equal(nextBuildNumber({baseVersionCode:102},2),104);
 for(const [base,run] of [[{},1],[{baseVersionCode:102},0],[{baseVersionCode:102},'2'],[{baseVersionCode:2100000000},1]]){
  assert.throws(()=>nextBuildNumber(base,run),/BUILD_NUMBER_INVALID/);
 }
});
