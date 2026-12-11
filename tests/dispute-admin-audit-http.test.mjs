import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisputeAdminAuditHttp} from '../server/proposals/dispute-admin-audit-http.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),origin='https://example.test';
const input={disputeId:id(4)};
const req=(body=input)=>new Request(origin+'/administrator/disputes/audit',{method:'POST',headers:{origin,authorization:'Bearer a.b.c','content-type':'application/json'},body:JSON.stringify(body)});
function fixture(mode='ok'){
 const calls=[],releases=[];let checks=0;
 const claims={sub:id(1),session_id:id(2),role:'authenticated',is_anonymous:false,exp:200};
 const handler=createDisputeAdminAuditHttp({enabled:true,origin,now:()=>100000,loginName:'pkaa_dispute_audit_reader_fixture',authClient:{auth:{getClaims:async()=>({data:{claims}}),getUser:async()=>({data:{user:{id:mode==='drift'&&++checks>1?id(9):id(1),is_anonymous:false}}})}},checkout:async()=>({query:async(s,p)=>{calls.push(s);if(s.startsWith('select (transaction_timestamp'))return {rows:[{fresh_statement:mode!=='dirty',role:'pkaa_dispute_audit_reader',login:'pkaa_dispute_audit_reader_fixture',claims:null,sub:null,claim_role:null,s:'0',l:'0',i:'0'}]};if(s==='commit'&&mode==='ambiguous')throw Error('lost commit');if(['begin','rollback','commit'].includes(s))return {command:s.toUpperCase()};if(s.includes('list_recruitment_dispute_decision_audit'))return {rows:[{result:mode==='unconfirmed'?[]:[{request_id:id(3),prior_status:'pending',next_status:'in_review',reason_code:'review_started',created_at:'2026-12-11T00:00:00Z',private:'secret'}]}]};return {rows:[]};},release:async d=>releases.push(d)})});
 return {handler,calls,releases};
}
test('confirmed decision projects receipt',async()=>{const f=fixture(),r=await f.handler(req());assert.equal(r.status,200);assert.deepEqual(await r.json(),{items:[{requestId:id(3),priorStatus:'pending',nextStatus:'in_review',reasonCode:'review_started',createdAt:'2026-12-11T00:00:00Z'}]});assert.deepEqual(f.releases,[false]);});
test('invalid confirmation and extra keys denied before checkout',async()=>{const f=fixture();for(const b of [{...input,confirmation:false},{...input,actor:id(1)},{...input,nextStatus:'resolved'},{...input,nextStatus:['in_review']}])assert.equal((await f.handler(req(b))).status,400);assert.equal(f.calls.length,0);});
test('conflict is confirmed separately',async()=>{const f=fixture('unconfirmed');assert.deepEqual(await (await f.handler(req())).json(),{items:[]});assert.ok(f.calls.includes('commit'));});
test('ambiguous commit never rolls back',async()=>{const f=fixture('ambiguous'),r=await f.handler(req());assert.equal(r.status,503);assert.deepEqual(await r.json(),{status:'outcome_unconfirmed'});assert.ok(!f.calls.includes('rollback'));assert.deepEqual(f.releases,[true]);});
test('credential drift rolls back',async()=>{const f=fixture('drift');assert.equal((await f.handler(req())).status,503);assert.ok(f.calls.includes('rollback'));assert.ok(!f.calls.includes('commit'));});
test('dirty checkout rejected',async()=>{const f=fixture('dirty');assert.equal((await f.handler(req())).status,503);assert.ok(!f.calls.includes('begin'));assert.deepEqual(f.releases,[true]);});
