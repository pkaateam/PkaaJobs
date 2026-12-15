import assert from 'node:assert/strict';
import {createProfileExportHandler} from '../server/proposals/profile-export-http.mjs';
const origin='https://preview.invalid',owner='00000000-0000-4000-8000-000000000071',other='00000000-0000-4000-8000-000000000072',sessionId='00000000-0000-4000-8000-000000000073';
const credential='synthetic.token.fixture',session={verified:true,anonymous:false,ownerId:owner,sessionId};
const row={id:owner,full_name:'Synthetic Candidate',phone:null,location:'Phnom Penh',bio:null,discipline:'Engineering',experience:null,education:null,employment_history:null,skills:'AutoCAD',qualifications:null,job_preferences:null,access_token:'PRIVATE TOKEN',role:'admin',cv_path:'PRIVATE DOCUMENT'};
const request=(overrides={})=>new Request(overrides.url||origin+'/privacy/profile-export',{method:overrides.method||'POST',headers:{origin,authorization:'Bearer '+credential,...overrides.headers},...(overrides.body!==undefined?{body:overrides.body}:{})});
let reads=0,verifications=0,mode='ok';
const dependencies={enabled:true,origin,verifySession:async token=>{assert.equal(token,credential);verifications++;return mode==='anonymous'?{...session,anonymous:true}:mode==='revoked'&&verifications>=3?null:session;},admit:async op=>{assert.deepEqual(op,{ownerId:owner,sessionId,operation:'profile-export'});return mode!=='limited';},readOwnProfile:async op=>{reads++;assert.equal(op.ownerId,owner);assert.equal(op.sessionId,sessionId);assert.equal(op.credential,credential);if(mode==='error')throw Error('PRIVATE PROVIDER FAILURE');return mode==='foreign'?{...row,id:other}:mode==='malformed'?{...row,phone:{private:'bad'}}:row;},now:()=>new Date('2026-12-03T00:00:00Z')};
const handler=createProfileExportHandler(dependencies);
assert.equal((await createProfileExportHandler()(request())).status,503);
assert.equal((await handler(request({method:'GET'}))).status,405);
assert.equal((await handler(request({headers:{origin:'https://foreign.invalid'}}))).status,403);
assert.equal((await handler(request({url:origin+'/privacy/profile-export?owner='+other}))).status,400);
assert.equal((await handler(request({body:JSON.stringify({ownerId:other})}))).status,400);
assert.equal((await handler(request({headers:{authorization:''}}))).status,401);
mode='anonymous';assert.equal((await handler(request())).status,403);
mode='limited';assert.equal((await handler(request())).status,429);
assert.equal(reads,0);
mode='ok';verifications=0;const result=await handler(request());assert.equal(result.status,200);assert.equal(verifications,3);
assert.match(result.headers.get('cache-control'),/no-store/);
const body=await result.json();assert.equal(body.profile.full_name,'Synthetic Candidate');assert.equal(Object.keys(body.profile).length,11);assert.ok(!JSON.stringify(body).includes('PRIVATE'));assert.equal(body.scope,'selected-profile-fields-only');
for(const state of ['foreign','malformed','error','revoked']){
 mode=state;verifications=0;const denied=await handler(request());assert.equal(denied.status,state==='revoked'?403:503);assert.ok(!JSON.stringify(await denied.json()).includes('PRIVATE'));
}
console.log('PASS inactive profile export proposal, verified owner/session, rate admission, field minimization and stale session denial (synthetic only)');
