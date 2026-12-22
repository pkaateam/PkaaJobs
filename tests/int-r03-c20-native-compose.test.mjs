import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {buildC20Native} from './int-r03-c20-native-auth-tracker.mjs';
test('C20 replaces only original native scenario, retaining Auth/CSP host isolation and teardown',()=>{
 const file=readFileSync(new URL('./ai-candidate-native-browser.mjs',import.meta.url),'utf8');
 const revised=buildC20Native(file),start=' const scenario=String.raw`',end='\n const script=scenario.replace(';
 const a=file.indexOf(start),b=file.indexOf(end,a),c=revised.indexOf(end,a);
 assert.equal(revised.slice(0,a),file.slice(0,a));assert.equal(revised.slice(c),file.slice(b).replace('PASS native full-page candidate login, account switch, actual refresh handler, fresh consent and logout','PASS C20 native full-page participant tracking, real Auth, session refresh and logout'));
 const scenario=revised.slice(a+start.length,c).trimEnd().replace(/`;$|;`$/,'');
 new Script(scenario);
 for(const s of ['cloudLogin','cloudLogout','cloudHistory','__pkaaNativeFixtureRefresh','a.expectRows'])assert.ok(scenario.includes(s));
 assert.throws(()=>buildC20Native('unrecognized fixture'));
});
