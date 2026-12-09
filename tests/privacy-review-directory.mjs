import assert from 'node:assert/strict';
import {createPrivacyReviewDirectory} from '../server/proposals/privacy-review-directory.mjs';
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=id(1),owner=id(2),second=id(3),requestId=id(4),clock=Date.parse('2026-12-03T12:00:00Z'),stamp='2026-12-03T11:00:00.000001Z';
const token='synthetic.fixture.token';
const row=(o,r)=>({owner_id:o,request_id:r,request_type:'data-access-review',state:'pending_review',created_at:stamp,private_note:'PRIVATE'});
let rows=[row(second,requestId),row(owner,requestId)],mode='normal',connections=0,checks=0,params,releases=[];
const config={enabled:true,now:()=>clock,verifyCredential:async t=>{assert.equal(t,token);return {sub:actor,session_id:id(9),role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;checks=0;return {query:async(sql,p)=>{
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users')){assert.deepEqual(p,[actor]);return {rows:[{id:actor}]};}
 if(sql.startsWith('select id from auth.sessions')){assert.deepEqual(p,[id(9),actor]);return {rows:mode==='revoked'?[]:[{id:id(9)}]};}
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,administrator:mode!=='denied'&&!(mode==='late-denial'&&++checks>1)}]};
 if(sql.startsWith('select owner_id,request_id')){params=p;return {rows};}
 throw Error('Unexpected fixture SQL');
 },release:async discard=>releases.push(discard)};}};
const list=createPrivacyReviewDirectory(config);
await assert.rejects(()=>createPrivacyReviewDirectory({...config,enabled:false})(token,actor));assert.equal(connections,0);
for(const filter of [{limit:51},{state:'deleted'},{type:'delete-now'},{ownerId:'invalid'},{cursor:{}},{extra:true}])await assert.rejects(()=>list(token,actor,filter));
assert.equal(connections,0);
const result=await list(token,actor,{limit:1,state:'pending_review',type:'data-access-review'});
assert.deepEqual(result.records,[{ownerId:second,requestId,type:'data-access-review',reviewState:'pending_review',createdAt:stamp}]);assert.equal(result.deletionEnabled,false);assert.deepEqual(result.nextCursor,{owner_id:second,request_id:requestId,created_at:stamp});assert.deepEqual(params,['pending_review','data-access-review',null,actor,null,null,null,2]);assert.equal(releases.at(-1),false);
rows=[row(owner,requestId)];const page2=await list(token,actor,{limit:1,cursor:result.nextCursor});assert.equal(page2.records[0].ownerId,owner);assert.equal(page2.nextCursor,null);assert.deepEqual(params.slice(4),[stamp,second,requestId,2]);
for(const bad of [[row(actor,requestId)],[row(owner,requestId),row(owner,requestId)],[row(owner,requestId),row(second,requestId)],[{...row(owner,requestId),state:'deleted'}],[{...row(owner,requestId),created_at:'invalid'}]]){rows=bad;await assert.rejects(()=>list(token,actor));assert.equal(releases.at(-1),true);}
rows=[row(owner,requestId)];await assert.rejects(()=>list(token,actor,{ownerId:second}));await assert.rejects(()=>list(token,actor,{state:'under_review'}));await assert.rejects(()=>list(token,actor,{cursor:{owner_id:owner,request_id:requestId,created_at:stamp}}));
for(const failure of ['denied','revoked','late-denial']){mode=failure;await assert.rejects(()=>list(token,actor));assert.equal(releases.at(-1),true);}
mode='normal';rows=[];assert.deepEqual(await list(token,actor),{records:[],nextCursor:null,deletionEnabled:false});
console.log('PASS privacy directory filters, composite cursor, minimized fields, self-review exclusion and authorization (synthetic connection)');
