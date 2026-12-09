import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisputeAdminQueueHttp} from '../server/proposals/dispute-admin-queue-http.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://example.test',url=origin+'/administrator/disputes/queue';
const req=(query='',headers={})=>new Request(url+query,{headers:{origin,authorization:'Bearer a.b.c',...headers}});
function fixture(mode='ok'){
 const calls=[],releases=[],claims={sub:id(1),session_id:id(2),role:'authenticated',is_anonymous:false,exp:200};
 const handler=createDisputeAdminQueueHttp({enabled:true,origin,now:()=>100000,loginName:'pkaa_dispute_review_fixture',authClient:{auth:{getClaims:async()=>({data:{claims}}),getUser:async()=>({data:{user:{id:mode==='mismatch'?id(9):id(1),is_anonymous:false}}})}},checkout:async()=>({query:async(s,p)=>{calls.push([s,p]);if(s.startsWith('select (transaction_timestamp'))return {rows:[{fresh_statement:mode!=='dirty',role:'pkaa_dispute_review',login:'pkaa_dispute_review_fixture',claims:null,sub:null,claim_role:null,s:'0',l:'0',i:'0'}]};if(s==='begin'||s==='rollback')return {command:s.toUpperCase()};if(s.includes('list_recruitment_dispute_queue'))return {rows:[{items:[{id:id(3),category:'vacancy_terms',status:'pending',reason:'secret'},{id:mode==='duplicate'?id(3):id(4),category:'application_process',status:'in_review'}]}]};return {rows:[]};},release:async d=>releases.push(d)})});
 return {handler,calls,releases};
}
test('bounded queue projection and lookahead',async()=>{const f=fixture();const r=await f.handler(req('?limit=1'));assert.equal(r.status,200);assert.deepEqual(await r.json(),{items:[{id:id(3),category:'vacancy_terms',status:'pending'}],nextCursor:id(3)});assert.deepEqual(f.releases,[false]);assert.equal(f.calls.filter(([s])=>s==='rollback').length,1);assert.equal(r.headers.get('cache-control'),'no-store, private');});
test('invalid parameters and credentials never checkout',async()=>{const f=fixture();for(const q of ['?limit=51','?limit=1&limit=2','?after=bad','?actor=bad'])assert.equal((await f.handler(req(q))).status,400);assert.equal((await f.handler(req('',{authorization:'invalid'}))).status,401);assert.equal(f.calls.length,0);});
test('identity mismatch denied',async()=>{const f=fixture('mismatch');assert.equal((await f.handler(req())).status,403);assert.equal(f.calls.length,0);});
test('dirty transaction rejected before begin',async()=>{const f=fixture('dirty');assert.equal((await f.handler(req())).status,503);assert.ok(!f.calls.some(([s])=>s==='begin'));assert.deepEqual(f.releases,[true]);});
test('duplicate rows fail closed',async()=>{const f=fixture('duplicate');assert.equal((await f.handler(req())).status,503);assert.ok(f.calls.some(([s])=>s==='rollback'));});
test('disabled endpoint',async()=>assert.equal((await createDisputeAdminQueueHttp()(req())).status,503));
test('browser GET without Origin needs same-origin fetch metadata',async()=>{const f=fixture();const browser=(site)=>new Request(url+'?limit=1',{headers:{authorization:'Bearer a.b.c','sec-fetch-site':site}});assert.equal((await f.handler(browser('same-origin'))).status,200);assert.equal((await f.handler(browser('cross-site'))).status,403);assert.equal((await f.handler(req('',{'sec-fetch-site':'cross-site'}))).status,403);});
