import assert from 'node:assert/strict';
import {createPrivacyAdminHandler} from '../server/proposals/privacy-admin-http.mjs';
const id=n=>'92000000-0000-4000-8000-'+String(n).padStart(12,'0');
const origin='https://fixture.invalid',actor=id(1),owner=id(2),requestId=id(3),eventId=id(4),credential='synthetic.fixture.token';
const createdAt='2026-12-03T11:00:00.000001Z';
const input={ownerId:owner,requestId,eventId,priorState:'pending_review',nextState:'under_review',reasonCode:'review_started',confirmation:true};
const req=(path='/privacy-admin/requests',body={},options={})=>new Request(options.url||origin+path,{method:options.method||'POST',headers:{origin,authorization:'Bearer '+credential,'content-type':'application/json',...options.headers},...(options.method==='GET'?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
let mode='normal',reads=0,writes=0,admissions=0;
const deps={enabled:true,origin,authorizeRequest:async token=>{assert.equal(token,credential);admissions++;if(mode==='denied')throw Error('PRIVATE');return {actorId:actor,allowed:mode!=='limited'};},list:async(token,who,filter)=>{reads++;assert.equal(token,credential);assert.equal(who,actor);return {records:[{ownerId:mode==='self'?actor:owner,requestId,type:'data-access-review',reviewState:'pending_review',createdAt,secret:'PRIVATE'}],nextCursor:null,deletionEnabled:mode==='unsafe',secret:'PRIVATE'};},review:async(token,who,data)=>{writes++;assert.equal(token,credential);assert.equal(who,actor);const {confirmation,...expected}=input;assert.deepEqual(data,expected);return {outcome:mode==='replay'?'existing':'created',eventId,requestId,reviewState:input.nextState,accountDeleted:mode==='unsafe',secret:'PRIVATE'};}};
const handler=createPrivacyAdminHandler(deps);
assert.equal((await createPrivacyAdminHandler({...deps,enabled:false})(req())).status,503);assert.equal(admissions,0);
for(const [request,status] of [[req('/privacy-admin/requests',{}, {method:'GET'}),405],[req('/privacy-admin/requests',{}, {headers:{origin:'https://foreign.invalid'}}),403],[req('/privacy-admin/requests',{}, {url:'https://foreign.invalid/privacy-admin/requests'}),403],[req('/privacy-admin/requests?owner='+owner),400],[req('/privacy-admin/delete'),404],[req('/privacy-admin/requests',{}, {headers:{authorization:''}}),401]])assert.equal((await handler(request)).status,status);
for(const state of ['denied','limited']){mode=state;assert.equal((await handler(req())).status,state==='denied'?403:429);}
mode='normal';
for(const invalid of [{limit:51},{state:'deleted'},{actorId:actor},{cursor:{}},'x'.repeat(2049)])assert.equal((await handler(req('/privacy-admin/requests',invalid))).status,400);
for(const invalid of [{...input,confirmation:false},{...input,nextState:'deleted'},{...input,actorId:actor}])assert.equal((await handler(req('/privacy-admin/decisions',invalid))).status,400);
assert.equal((await handler(req('/privacy-admin/decisions',{...input,ownerId:actor}))).status,403);assert.equal(reads,0);assert.equal(writes,0);
const listing=await handler(req('/privacy-admin/requests',{limit:1}));assert.equal(listing.status,200);assert.match(listing.headers.get('cache-control'),/no-store/);assert.deepEqual(await listing.json(),{status:'ok',page:{records:[{ownerId:owner,requestId,type:'data-access-review',reviewState:'pending_review',createdAt}],nextCursor:null,deletionEnabled:false}});
for(const state of ['normal','replay']){mode=state;const result=await handler(req('/privacy-admin/decisions',input));assert.equal(result.status,state==='normal'?201:200);assert.deepEqual(await result.json(),{status:'recorded',eventId,requestId,reviewState:'under_review',accountDeleted:false});}
mode='unsafe';assert.equal((await handler(req())).status,503);assert.equal((await handler(req('/privacy-admin/decisions',input))).status,503);mode='self';assert.equal((await handler(req())).status,503);
console.log('PASS gated administrator privacy API, authorization, limits, explicit confirmation, minimized output and no deletion (synthetic dependencies)');
