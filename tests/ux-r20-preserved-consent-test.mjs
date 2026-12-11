// Verify that consent runtime changes are restricted to the exact branch admission.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const path=new URL('./local-candidate-consent-runtime.mjs',import.meta.url);
const source=readFileSync(path,'utf8');
const old="['refs/heads/develop/build-006-authentication','refs/heads/develop/can-r07-c08-c03-b03-o-body-boundary'].includes(process.env.GITHUB_REF)",updated="(['refs/heads/develop/build-006-authentication','refs/heads/develop/can-r07-c08-c03-b03-o-body-boundary'].includes(process.env.GITHUB_REF)||isUxR20DisposablePush(process.env))",added="\nimport {isUxR20DisposablePush} from './ux-r20-disposable-branch.mjs';";
assert.equal(source.split(updated).length,2);
assert.equal(source.split(added).length,2);
const restored=Buffer.from(source.replace(updated,old).replace(added,''),'utf8');
const hash=createHash('sha1').update('blob '+restored.length+'\0').update(restored).digest('hex');
assert.equal(hash,'b703fc62ce324e8f077b719b8d1cb722b3f57d35');
console.log('PASS original candidate consent regression preserved except exact test-branch admission');
