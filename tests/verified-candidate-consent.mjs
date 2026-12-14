import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {createCandidateReservationReviewHandler,createDurableCandidateReservationReview,createDurableCandidateReservationReviewTransaction} from '../server/proposals/candidate-reservation-review-http.mjs';
import {createVerifiedCandidateConsent,createVerifiedCandidateReservation,createVerifiedCandidateAdmission} from '../server/proposals/verified-candidate-consent.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),session=id(2),revision=id(3),issuer='https://fixture.supabase.co/auth/v1',token='synthetic.fixture.token';
const start=Date.parse('2026-12-08T00:00:00Z');
let mode,now,calls,releases,verified,connections,gates,bindings,boundReads,poolReads;
function reset(m='normal'){mode=m;now=start;calls=[];releases=[];verified=0;connections=0;gates=0;bindings=0;boundReads=0;poolReads=0;}
reset();
const auth={
 async getClaims(value){assert.equal(value,token);verified++;if(mode==='forged')return {error:Error('private provider detail')};return {data:{claims:{iss:issuer,aud:'authenticated',role:'authenticated',is_anonymous:mode==='anonymous',sub:mode==='identityChanged'&&verified===2?id(9):actor,session_id:mode==='sessionChanged'&&verified===2?id(8):session,exp:start/1000+(mode==='expired'?-1:60),iat:start/1000-60}}};},
 async getUser(value){assert.equal(value,token);return {data:{user:{id:mode==='wrongUser'?id(9):mode==='identityChanged'&&verified===2?id(9):actor,role:'authenticated',is_anonymous:false,banned_until:mode==='banned'?'2099-01-01T00:00:00Z':null}}};}
};
const config={auth,issuer,now:()=>now,connect:async()=>{connections++;if(mode==='expiredCheckout')now+=61000;return {async query(sql,params){calls.push({sql,params});
 if(sql.includes(' as pool_clean,')){
  poolReads++;
  const clean=!(mode==='dirtyCheckout'&&poolReads===1||mode==='dirtyAfterCommit'&&poolReads===2||mode==='dirtyReservationRelease'&&poolReads===4);
  return {rows:[{pool_clean:mode==='unknownPoolState'?null:clean,pool_statement:mode==='changedPoolBounds'&&poolReads===2?'6s':'0',pool_lock:'0',pool_idle:'0'}]};
 }
 if(sql.startsWith('begin'))return {command:'BEGIN'};
 if(sql==='rollback'){if(mode==='rollbackFailure')throw Error('private rollback detail');return {command:'ROLLBACK'};}
 if(sql==='commit')return {command:mode==='commitFailure'?'ROLLBACK':'COMMIT'};
 if(sql.startsWith("select set_config('statement_timeout'")){assert.equal(sql,"select set_config('statement_timeout','5s',true),set_config('lock_timeout','3s',true),set_config('idle_in_transaction_session_timeout','20s',true)");assert.equal(params,undefined);if(mode==='timeoutSetupFailure')throw Error('private setting detail');return {rows:[{}]};}
 if(sql.startsWith("select current_setting('statement_timeout'")){
  boundReads++;
  const late=boundReads===2,lateReservation=boundReads===4;
  return {rows:[{statement_limit:mode==='unsafeTimeout'||mode==='lateStatementTimeout'&&late?'0':'5s',lock_limit:mode==='lateLockTimeout'&&late?'4s':'3s',idle_limit:mode==='lateIdleTimeout'&&late||mode==='lateReservationBounds'&&lateReservation?'21s':'20s'}]};
 }
 if(sql.startsWith('select set_config')){assert.deepEqual(JSON.parse(params[0]),{sub:actor,session_id:session,role:'authenticated',is_anonymous:false});assert.deepEqual(params.slice(1),[actor,'authenticated']);return {rows:[{}]};}
 if(sql.startsWith('select (auth.jwt()::jsonb=')){assert.ok(sql.includes("nullif(current_setting('request.jwt.claim',true),'') is null"));bindings++;assert.deepEqual(JSON.parse(params[0]),{sub:actor,session_id:session,role:'authenticated',is_anonymous:false});assert.equal(params[1],actor);return {rows:[{context_ok:mode==='contextMismatch'||mode==='legacyContext'||(mode==='lateContextMismatch'||mode==='lateLegacyContext')&&bindings===2?false:mode==='contextUnknown'?null:mode==='contextMalformed'?'true':true}]};}
 if(sql.startsWith('select auth.uid()')){gates++;return {rows:[{actor:mode==='wrongDbActor'?id(9):actor,active:!(mode==='revoked'||mode==='lateRevocation'&&gates===2)}]};}
 if(sql.startsWith('select role')){assert.deepEqual(params,[actor]);return {rows:mode==='employer'?[{role:'employer'}]:mode==='ambiguous'?[{role:'candidate'},{role:'admin'}]:[{role:'candidate'}]};}
 if(sql.includes('review_candidate_alert_consent_revision()'))return {rows:[{revision:mode==='disabledPreference'?null:revision}]};
 if(sql.includes('review_admit_candidate_alert()')){assert.equal(params,undefined);if(mode==='workFailure'||mode==='quotaTimeout')throw Error('private quota detail');return {rows:[{allowed:mode==='unsafeResult'?'true':mode!=='stale'}]};}
 if(sql.includes('review_reserve_candidate_alert(')){assert.deepEqual(params,[id(4),id(5),revision]);if(mode==='workFailure'||mode==='rollbackFailure'||mode==='reservationTimeout')throw Error('private database detail');if(mode==='lateExpiry')now+=61000;return {rows:[{result:{status:mode==='stale'?'not_reserved':'reserved_for_review',deliveryAuthorized:mode==='unsafeResult'}}]};}
 if(sql.includes('review_set_candidate_alert_consent(')){assert.deepEqual(params,[true,'en',true,revision]);if(mode==='workFailure'||mode==='rollbackFailure')throw Error('private database detail');if(mode==='lateExpiry')now+=61000;return {rows:[{accepted:mode!=='stale'}]};}
 throw Error('Unexpected query');
 },async release(destroy){releases.push(destroy);}};}};
const confirmation={action:'confirm',granted:true,locale:'en',confirmed:true,revision};
const api=createVerifiedCandidateConsent({...config,enabled:true});
const reject=async fn=>assert.rejects(fn,{message:'Candidate consent authorization unavailable'});
await reject(()=>createVerifiedCandidateConsent(config).execute(token,{action:'revision'}));assert.equal(connections,0);
assert.deepEqual(await api.execute(token,{action:'revision'}),{status:'confirmation_required',revision,deliveryAuthorized:false});assert.equal(verified,2);assert.equal(gates,2);assert.deepEqual(releases,[false]);
reset();assert.deepEqual(await api.execute(token,confirmation),{status:'confirmed',deliveryAuthorized:false});assert.ok(calls.at(-1).sql.includes(' as pool_clean,'));assert.equal(calls.at(-2).sql,'commit');
reset('stale');assert.deepEqual(await api.execute(token,confirmation),{status:'not_confirmed',deliveryAuthorized:false});
reset('disabledPreference');assert.deepEqual(await api.execute(token,{action:'revision'}),{status:'unavailable',deliveryAuthorized:false});
for(const m of ['forged','anonymous','expired','wrongUser','banned']){reset(m);await reject(()=>api.execute(token,confirmation));assert.equal(connections,0);}
for(const m of ['revoked','wrongDbActor','employer','ambiguous','lateRevocation','identityChanged','sessionChanged','lateExpiry','workFailure','rollbackFailure','commitFailure']){
 reset(m);await reject(()=>api.execute(token,confirmation));assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,m==='commitFailure'?'commit':'rollback');
 if(['revoked','wrongDbActor','employer','ambiguous'].includes(m))assert.ok(!calls.some(c=>c.sql.includes('review_set_candidate_alert_consent')));
}
reset();for(const request of [{...confirmation,ownerId:id(9)},{...confirmation,sessionId:id(8)},{...confirmation,confirmed:false},{...confirmation,revision:'invalid'},{action:'sql'}])await reject(()=>api.execute(token,request));assert.equal(connections,0);
console.log('PASS verified candidate consent: provider identity, strict live gate, role isolation, revision binding, stale denial, expiry, rollback, connection disposal and minimal response');

const reservation={action:'reserve',alertId:id(4),jobId:id(5),revision};
const reserve=createVerifiedCandidateReservation({...config,enabled:true});
reset();await reject(()=>createVerifiedCandidateReservation(config).execute(token,reservation));await reject(()=>api.execute(token,reservation));await reject(()=>reserve.execute(token,confirmation));
for(const request of [{...reservation,ownerId:id(9)},{...reservation,sessionId:id(8)},{...reservation,jobId:'invalid'},{...reservation,deliveryAuthorized:true}])await reject(()=>reserve.execute(token,request));assert.equal(connections,0);
assert.deepEqual(await reserve.execute(token,reservation),{status:'reserved_for_review',deliveryAuthorized:false});assert.equal(verified,2);assert.equal(gates,2);assert.deepEqual(releases,[false]);
reset('stale');assert.deepEqual(await reserve.execute(token,reservation),{status:'not_reserved',deliveryAuthorized:false});
for(const m of ['forged','anonymous','expired','wrongUser','banned']){reset(m);await reject(()=>reserve.execute(token,reservation));assert.equal(connections,0);}
for(const m of ['revoked','wrongDbActor','employer','ambiguous','lateRevocation','identityChanged','sessionChanged','lateExpiry','workFailure','rollbackFailure','commitFailure','unsafeResult']){reset(m);await reject(()=>reserve.execute(token,reservation));assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,m==='commitFailure'?'commit':'rollback');if(['revoked','wrongDbActor','employer','ambiguous'].includes(m))assert.ok(!calls.some(c=>c.sql.includes('review_reserve_candidate_alert')));}
console.log('PASS verified reservation adapter: separate disabled API, credential binding, parameter validation, minimal non-delivery result, precommit recheck, rollback and disposal');

// B03-E request-boundary regression: no getter execution, hidden fields,
// inherited identity, symbol fields or unsanitized proxy exceptions.
reset();let getterReads=0;
const getterRequest={...reservation};Object.defineProperty(getterRequest,'jobId',{enumerable:true,get(){getterReads++;return id(5);}});
const hidden={...reservation};Object.defineProperty(hidden,'ownerId',{value:id(9)});
const inherited=Object.assign(Object.create({ownerId:id(9)}),reservation);
const symbolic={...reservation,[Symbol('hidden')]:true};
const proxy=new Proxy({...reservation},{ownKeys(){throw Error('private request detail');}});
for(const request of [getterRequest,hidden,inherited,symbolic,proxy])await reject(()=>reserve.execute(token,request));
assert.equal(getterReads,0);assert.equal(connections,0);
const mutable={...reservation};const pending=reserve.execute(token,mutable);mutable.jobId=id(9);mutable.revision=id(8);mutable.ownerId=id(9);
assert.deepEqual(await pending,{status:'reserved_for_review',deliveryAuthorized:false});
assert.ok(calls.some(x=>x.sql.includes('review_reserve_candidate_alert')&&x.params[1]===id(5)&&x.params[2]===revision));
console.log('PASS reservation request snapshot: accessor, inherited, hidden and symbol denial; immutable admitted parameters and sanitized errors');

const reviewOrigin='https://review.example.invalid',reviewPath='/review/candidate-alert-reservation';
const reviewBody=JSON.stringify({alertId:reservation.alertId,jobId:reservation.jobId,revision});
const httpRequest=({body=reviewBody,method='POST',url=reviewOrigin+reviewPath,headers={}}={})=>new Request(url,{method,headers:{origin:reviewOrigin,'content-type':'application/json',authorization:'Bearer '+token,...headers},...(method==='GET'?{}:{body})});
let admitted=0,executed=0,admission=true;
const httpConfig={origin:reviewOrigin,admit:async credential=>{assert.equal(credential,token);admitted++;return admission;},execute:async(credential,operation)=>{executed++;return reserve.execute(credential,operation);}};
const http=createCandidateReservationReviewHandler({...httpConfig,enabled:true});
async function httpResult(handler,request,code,status){const response=await handler(request);assert.equal(response.status,code);assert.equal(response.headers.get('cache-control'),'no-store, private');assert.deepEqual(await response.json(),{status,deliveryAuthorized:false});}
reset();
await httpResult(createCandidateReservationReviewHandler(httpConfig),httpRequest(),503,'unavailable');
await httpResult(http,httpRequest({method:'GET'}),405,'method_not_allowed');
await httpResult(http,httpRequest({headers:{origin:'https://foreign.invalid'}}),403,'denied');
await httpResult(http,httpRequest({url:'https://foreign.invalid'+reviewPath}),403,'denied');
await httpResult(http,httpRequest({url:reviewOrigin+'/wrong'}),404,'not_found');
await httpResult(http,httpRequest({url:reviewOrigin+reviewPath+'?owner=1'}),400,'invalid_request');
await httpResult(http,httpRequest({headers:{authorization:'Bearer invalid'}}),401,'unauthorized');
for(const body of ['{}','[1]',reviewBody.slice(0,-1)+',"ownerId":"x"}',reviewBody.replace('"jobId"','"alertId"'),reviewBody.replace('"jobId"','"\\u006aobId"'),reviewBody.slice(0,-1)+',"deliveryAuthorized":true}','{'])await httpResult(http,httpRequest({body}),400,'invalid_request');
await httpResult(http,httpRequest({body:'x'.repeat(1025)}),413,'invalid_request');
await httpResult(http,httpRequest({headers:{'content-length':'1025'}}),413,'invalid_request');
await httpResult(http,httpRequest({headers:{'content-length':'1'}}),400,'invalid_request');
await httpResult(http,httpRequest({headers:{'content-encoding':'gzip'}}),400,'invalid_request');
// B03-O: incomplete bodies must never reach admission, even when an
// upstream cancellation callback does not settle.
const encoder=new TextEncoder();
const streamed=(body,signal)=>new Request(reviewOrigin+reviewPath,{method:'POST',headers:{origin:reviewOrigin,'content-type':'application/json',authorization:'Bearer '+token},body,duplex:'half',signal});
const preAborted=new AbortController();preAborted.abort();
await httpResult(http,streamed(new ReadableStream({start(c){c.enqueue(encoder.encode(reviewBody));c.close();}}),preAborted.signal),400,'invalid_request');
let cancelled=0;
const stalled=()=>new ReadableStream({start(c){c.enqueue(encoder.encode('{'));},cancel(){cancelled++;return new Promise(()=>{});}});
const aborter=new AbortController();
const abortTimer=setTimeout(()=>aborter.abort(),10);
try{await httpResult(http,streamed(stalled(),aborter.signal),400,'invalid_request');}finally{clearTimeout(abortTimer);}
assert.equal(cancelled,1);
await httpResult(http,streamed(stalled()),400,'invalid_request');
assert.equal(cancelled,2);
await httpResult(http,streamed(new ReadableStream({start(c){c.enqueue(new Uint8Array(0));c.enqueue(encoder.encode(reviewBody));c.close();}})),400,'invalid_request');
console.log('PASS bounded reservation body: pre-abort, in-flight abort, stalled deadline, nonsettling cancellation, empty-chunk rejection and no admission');
assert.equal(admitted,0);assert.equal(executed,0);assert.equal(connections,0);
admission=false;await httpResult(http,httpRequest(),429,'rate_limited');assert.equal(executed,0);
admission=undefined;await httpResult(http,httpRequest(),503,'unavailable');assert.equal(executed,0);
admission=true;await httpResult(http,httpRequest(),200,'reserved_for_review');assert.equal(executed,1);
await httpResult(http,streamed(new ReadableStream({start(c){c.enqueue(encoder.encode(reviewBody.slice(0,20)));c.enqueue(encoder.encode(reviewBody.slice(20)));c.close();}})),200,'reserved_for_review');assert.equal(executed,2);
reset('stale');await httpResult(http,httpRequest(),200,'not_reserved');
reset('lateRevocation');await httpResult(http,httpRequest(),503,'outcome_unconfirmed');assert.deepEqual(releases,[true]);
const unsafe=createCandidateReservationReviewHandler({...httpConfig,enabled:true,execute:async()=>({status:'reserved_for_review',deliveryAuthorized:true,ownerId:actor})});
await httpResult(unsafe,httpRequest(),503,'outcome_unconfirmed');
console.log('PASS inactive reservation HTTP review: default disabled, exact origin and route, bounded canonical JSON, duplicate keys, admission contract, sanitized non-delivery outcomes and rollback');

// B03-G admission is separate, credential only, strict commit before result.
const admissionApi=createVerifiedCandidateAdmission({...config,enabled:true});
reset();await reject(()=>createVerifiedCandidateAdmission(config).admit(token));assert.equal(connections,0);assert.equal(admissionApi.execute,undefined);
assert.equal(await admissionApi.admit(token),true);assert.equal(gates,2);assert.equal(verified,2);assert.deepEqual(releases,[false]);
reset('stale');assert.equal(await admissionApi.admit(token),false);assert.ok(calls.at(-1).sql.includes(' as pool_clean,'));assert.equal(calls.at(-2).sql,'commit');
for(const m of ['forged','anonymous','expired','wrongUser','banned']){reset(m);await reject(()=>admissionApi.admit(token));assert.equal(connections,0);}
for(const m of ['revoked','employer','ambiguous','lateRevocation','identityChanged','sessionChanged','workFailure','commitFailure','unsafeResult']){reset(m);await reject(()=>admissionApi.admit(token));assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,m==='commitFailure'?'commit':'rollback');}
console.log('PASS candidate-specific admission adapter: default disabled, credential only, strict role/session, committed quota boolean, rollback and disposal');

const durable=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true});
reset();await httpResult(createDurableCandidateReservationReview(),httpRequest(),503,'unavailable');assert.equal(connections,0);
await httpResult(durable,httpRequest({body:'{}'}),400,'invalid_request');assert.equal(connections,0);
reset('stale');await httpResult(durable,httpRequest(),429,'rate_limited');assert.equal(connections,1);assert.ok(calls.at(-1).sql.includes(' as pool_clean,'));assert.equal(calls.at(-2).sql,'commit');assert.ok(!calls.some(c=>c.sql.includes('review_reserve_candidate_alert')));
reset('commitFailure');await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(connections,1);assert.ok(!calls.some(c=>c.sql.includes('review_reserve_candidate_alert')));
reset();await httpResult(durable,httpRequest(),200,'reserved_for_review');assert.equal(connections,2);assert.equal(verified,4);assert.equal(gates,4);assert.deepEqual(releases,[false,false]);
const debit=calls.findIndex(c=>c.sql.includes('review_admit_candidate_alert()')),reservationCall=calls.findIndex(c=>c.sql.includes('review_reserve_candidate_alert(')),firstCommit=calls.findIndex(c=>c.sql==='commit');
assert.ok(debit>=0&&firstCommit>debit&&reservationCall>firstCommit);
reset('unsafeResult');await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(connections,1);
console.log('PASS durable reservation HTTP factory: mandatory committed admission before independent reservation, confirmed exhaustion, no fallback, no reservation on admission failure');

for(const m of ['timeoutSetupFailure','unsafeTimeout']){
 reset(m);await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(connections,1);assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,'rollback');assert.ok(!calls.some(c=>c.sql.startsWith("select set_config('request.jwt.claims'")||c.sql.includes('review_admit_candidate_alert()')));
}
reset('quotaTimeout');await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(connections,1);assert.deepEqual(releases,[true]);assert.ok(!calls.some(c=>c.sql.includes('review_reserve_candidate_alert(')));
reset();await httpResult(durable,httpRequest(),200,'reserved_for_review');
assert.equal(calls.filter(c=>c.sql.startsWith("select set_config('statement_timeout'")).length,2);
assert.equal(calls.filter(c=>c.sql.startsWith("select current_setting('statement_timeout'")).length,4);
console.log('PASS bounded candidate transactions: confirmed local limits before claims, setup failure and timeout fail closed, no admission fallback or reservation on timeout');

reset('expiredCheckout');await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(connections,1);assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,'rollback');assert.ok(!calls.some(c=>c.sql.startsWith("select set_config('request.jwt.claims'")||c.sql.includes('review_admit_candidate_alert()')));
reset('reservationTimeout');await httpResult(durable,httpRequest(),503,'outcome_unconfirmed');assert.equal(connections,2);assert.deepEqual(releases,[false,true]);assert.equal(calls.filter(c=>c.sql==='commit').length,1);assert.equal(calls.at(-1).sql,'rollback');assert.equal(calls.filter(c=>c.sql.includes('review_reserve_candidate_alert(')).length,1);
console.log('PASS reservation timeout boundary: expired checkout rejected before claims, committed admission retained, failed reservation discarded without retry');

// A busy event loop can deliver a promise rejection before its expired timer.
// Move only the monotonic clock, so the timer callback cannot win this race.
for(const stage of ['admission','reservation']){
 const reserving=stage==='reservation';
 const target=reserving?'review_reserve_candidate_alert(':'review_admit_candidate_alert()';
 for(const elapsed of [4999,5000,5001]){
  reset();
  let tick=0;
  const clock=mock.method(performance,'now',()=>tick);
  try{
   const handler=createDurableCandidateReservationReview({...config,enabled:true,origin:reviewOrigin,connect:async()=>{
    const client=await config.connect();
    return {...client,async query(sql,params){
     const result=await client.query(sql,params);
     if(!sql.includes(target))return result;
     tick+=elapsed;
     throw Error('Synthetic query rejection');
    }};
   }});
   await httpResult(handler,httpRequest(),503,reserving?'outcome_unconfirmed':'unavailable');
  }finally{clock.mock.restore();}
  const index=calls.findIndex(call=>call.sql.includes(target));
  assert.ok(index>=0);
  assert.deepEqual(calls.slice(index+1).map(call=>call.sql),elapsed<5000?['rollback']:[]);
  assert.equal(calls.filter(call=>call.sql==='commit').length,reserving?1:0);
  assert.equal(connections,reserving?2:1);
  assert.deepEqual(releases,reserving?[false,true]:[true]);
 }
}
console.log('PASS admission and reservation rejection timing, rollback only before the deadline, no late SQL or retry, earlier commit retained');

for(const m of ['contextMismatch','contextUnknown','contextMalformed']){
 reset(m);await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(connections,1);assert.equal(bindings,1);assert.equal(gates,0);assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,'rollback');assert.ok(!calls.some(c=>c.sql.includes('review_admit_candidate_alert()')||c.sql.includes('review_reserve_candidate_alert(')));
}
reset('lateContextMismatch');await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(connections,1);assert.equal(bindings,2);assert.equal(gates,1);assert.deepEqual(releases,[true]);assert.ok(!calls.some(c=>c.sql==='commit'||c.sql.includes('review_reserve_candidate_alert(')));
reset();await httpResult(durable,httpRequest(),200,'reserved_for_review');assert.equal(bindings,4);assert.equal(gates,4);
console.log('PASS verified candidate context binding: strict boolean readback before lifecycle locks and precommit, context mismatch rollback, no reservation fallback');

for(const m of ['lateStatementTimeout','lateLockTimeout','lateIdleTimeout']){
 reset(m);await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(boundReads,2);assert.equal(connections,1);assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,'rollback');assert.ok(calls.some(c=>c.sql.includes('review_admit_candidate_alert()')));assert.ok(!calls.some(c=>c.sql==='commit'||c.sql.includes('review_reserve_candidate_alert(')));
}
reset('lateReservationBounds');await httpResult(durable,httpRequest(),503,'outcome_unconfirmed');assert.equal(boundReads,4);assert.equal(connections,2);assert.deepEqual(releases,[false,true]);assert.equal(calls.filter(c=>c.sql==='commit').length,1);assert.equal(calls.at(-1).sql,'rollback');assert.equal(calls.filter(c=>c.sql.includes('review_reserve_candidate_alert(')).length,1);
console.log('PASS precommit timeout integrity: all three limits revalidated, admission rollback, committed debit retained on reservation drift, failed connections discarded');

for(const m of ['dirtyCheckout','unknownPoolState']){
 reset(m);await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(poolReads,1);assert.equal(connections,1);assert.deepEqual(releases,[true]);assert.ok(!calls.some(c=>c.sql.startsWith('begin')||c.sql.includes('review_admit_candidate_alert()')));
}
for(const m of ['dirtyAfterCommit','changedPoolBounds']){
 reset(m);await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(poolReads,2);assert.equal(connections,1);assert.deepEqual(releases,[true]);assert.equal(calls.filter(c=>c.sql==='commit').length,1);assert.ok(!calls.some(c=>c.sql==='rollback'||c.sql.includes('review_reserve_candidate_alert(')));
}
reset('dirtyReservationRelease');await httpResult(durable,httpRequest(),503,'outcome_unconfirmed');assert.equal(poolReads,4);assert.deepEqual(releases,[false,true]);assert.equal(calls.filter(c=>c.sql==='commit').length,2);assert.ok(!calls.some(c=>c.sql==='rollback'));
reset();await httpResult(durable,httpRequest(),200,'reserved_for_review');assert.equal(poolReads,4);assert.deepEqual(releases,[false,false]);
console.log('PASS candidate connection hygiene: clean checkout, exact postcommit settings restoration, contaminated connections discarded, committed outcomes never retried or rolled back');

for(const m of ['legacyContext','lateLegacyContext']){
 reset(m);await httpResult(durable,httpRequest(),503,'unavailable');assert.equal(connections,1);assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,'rollback');
 assert.equal(bindings,m==='legacyContext'?1:2);assert.equal(gates,m==='legacyContext'?0:1);
 assert.equal(calls.some(c=>c.sql.includes('review_admit_candidate_alert()')),m==='lateLegacyContext');
 assert.ok(!calls.some(c=>c.sql==='commit'||c.sql.includes('review_reserve_candidate_alert(')));
}
console.log('PASS candidate legacy JWT context exclusion: explicit absence check, initial and precommit denial, no reservation fallback');

// B03-P: cancellation after admission starts is not cancellation of a
// committed transaction. Do not start new work or undo the debit.
for(const modeOfAdmission of ['normal','stale','commitFailure']){
 reset(modeOfAdmission);
 const controller=new AbortController();
 const cancelledDurable=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true,
  connect:async()=>{const c=await config.connect();return {...c,async query(sql,params){const result=await c.query(sql,params);if(sql==='commit')controller.abort();return result;}};}
 });
 await httpResult(cancelledDurable,streamed(new ReadableStream({start(c){c.enqueue(encoder.encode(reviewBody));c.close();}}),controller.signal),503,'unavailable');
 assert.equal(connections,1);assert.equal(calls.filter(c=>c.sql==='commit').length,1);
 assert.ok(!calls.some(c=>c.sql.includes('review_reserve_candidate_alert(')));
 if(modeOfAdmission==='commitFailure')assert.deepEqual(releases,[true]);
 else{assert.deepEqual(releases,[false]);assert.ok(!calls.some(c=>c.sql==='rollback'));}
}
// Once reservation starts, preserve its independently confirmed outcome
// rather than falsely claiming the operation was cancelled.
reset();
const lateAbort=new AbortController();
const lateDurable=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true,
 connect:async()=>{const c=await config.connect(),n=connections;return {...c,async query(sql,params){const result=await c.query(sql,params);if(n===2&&sql.includes('review_reserve_candidate_alert('))lateAbort.abort();return result;}};}
});
await httpResult(lateDurable,streamed(new ReadableStream({start(c){c.enqueue(encoder.encode(reviewBody));c.close();}}),lateAbort.signal),200,'reserved_for_review');
assert.equal(connections,2);assert.equal(calls.filter(c=>c.sql==='commit').length,2);assert.deepEqual(releases,[false,false]);assert.ok(!calls.some(c=>c.sql==='rollback'));
console.log('PASS admission cancellation: committed debit retained, no reservation checkout, no retry or refund; already-started reservation outcome preserved');

// B03-Q: a stalled verification must not hold the caller indefinitely or
// authorize late database work. Exercise the real transaction composition.
for(const stallAt of [1,2]){
 reset();
 let invocations=0,settleLate;
 const claims=Object.freeze({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:start/1000+60});
 const bounded=createDurableCandidateReservationReviewTransaction({enabled:true,origin:reviewOrigin,connect:config.connect,now:()=>now,verifyCredential:async value=>{
  assert.equal(value,token);
  if(++invocations===stallAt)return new Promise((resolve,reject)=>{settleLate=stallAt===1?()=>resolve(claims):()=>reject(Error('private late provider detail'));});
  return claims;
 }});
 await httpResult(bounded,httpRequest(),503,'unavailable');
 assert.equal(invocations,stallAt);assert.equal(connections,stallAt-1);
 assert.ok(!calls.some(c=>c.sql==='commit'||c.sql.includes('review_reserve_candidate_alert(')));
 if(stallAt===1){assert.deepEqual(calls,[]);assert.deepEqual(releases,[]);}
 else{assert.ok(calls.some(c=>c.sql.includes('review_admit_candidate_alert()')));assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(releases,[true]);}
 const completed=calls.length;assert.equal(typeof settleLate,'function');settleLate();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,completed);assert.equal(connections,stallAt-1);assert.equal(invocations,stallAt);
}
console.log('PASS bounded candidate credential verification: initial and precommit stalls denied, late fulfillment/rejection ignored, no retry or reservation and failed transaction discarded');

// B03-R: initial and second checkout stalls must not resume SQL, even if
// the connector supplies a client later. A prior debit stays committed.
for(const stallAt of [1,2]){
 reset();
 let attempts=0,finish,lateQueries=0,lateDiscards=[];
 const bounded=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true,
  connect:async()=>{
   if(++attempts!==stallAt)return config.connect();
   return new Promise(resolve=>{finish=()=>resolve({async query(){lateQueries++;throw Error('Unexpected late query');},async release(discard){lateDiscards.push(discard);if(stallAt===2)throw Error('private disposal detail');}});});
  }
 });
 await httpResult(bounded,httpRequest(),503,stallAt===1?'unavailable':'outcome_unconfirmed');
 assert.equal(attempts,stallAt);assert.equal(connections,stallAt-1);assert.equal(typeof finish,'function');
 assert.equal(calls.filter(c=>c.sql==='commit').length,stallAt-1);
 assert.ok(!calls.some(c=>c.sql==='rollback'||c.sql.includes('review_reserve_candidate_alert(')));
 assert.deepEqual(releases,stallAt===1?[]:[false]);
 const before=calls.length;finish();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(lateQueries,0);assert.deepEqual(lateDiscards,[true]);assert.equal(calls.length,before);assert.equal(attempts,stallAt);
}
reset();
let rejectLate,attempts=0;
const rejectedCheckout=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true,
 connect:async()=>{attempts++;return new Promise((_,reject)=>{rejectLate=reject;});}
});
await httpResult(rejectedCheckout,httpRequest(),503,'unavailable');
rejectLate(Error('private late checkout detail'));await new Promise(resolve=>setImmediate(resolve));
assert.equal(attempts,1);assert.equal(connections,0);assert.deepEqual(calls,[]);assert.deepEqual(releases,[]);
console.log('PASS bounded candidate checkout: initial and second stall, late client discard without SQL, committed debit retained, late rejection and discard failure sanitized, no retry');

// B03-S: a stalled final release must fail closed without a second
// release, new SQL or replay of a confirmed commit.
for(const [scenario,stallAt,expectedCommits] of [['normal',1,1],['normal',2,2],['lateRevocation',1,0]]){
 reset(scenario);
 let releaseCalls=[],finish;
 const bounded=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true,
  connect:async()=>{
   const c=await config.connect(),n=connections;
   return {...c,async release(discard){
    releaseCalls.push([n,discard]);
    await c.release(discard);
    if(n===stallAt)return new Promise((resolve,reject)=>{finish=stallAt===2?()=>reject(Error('private late release detail')):resolve;});
   }};
  }
 });
 await httpResult(bounded,httpRequest(),503,stallAt===2?'outcome_unconfirmed':'unavailable');
 assert.equal(connections,stallAt);assert.equal(calls.filter(c=>c.sql==='commit').length,expectedCommits);
 assert.equal(calls.filter(c=>c.sql.includes('review_reserve_candidate_alert(')).length,stallAt===2?1:0);
 assert.equal(calls.filter(c=>c.sql==='rollback').length,expectedCommits===0?1:0);
 assert.deepEqual(releaseCalls,stallAt===2?[[1,false],[2,false]]:[[1,expectedCommits===0]]);
 assert.equal(typeof finish,'function');const before=calls.length;finish();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,before);assert.equal(releaseCalls.length,stallAt);assert.equal(connections,stallAt);
}
console.log('PASS bounded candidate final release: admission and reservation commit retained, failed transaction discarded, late settlement sanitized, no retry, second release or late SQL');

// B03-T: dispatching COMMIT establishes a terminal SQL boundary if its
// acknowledgement is lost or non-confirming. Never send another query.
for(const stage of [1,2]){
 for(const fault of ['throw','missing','rollback']){
  reset();
  const uncertain=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true,
   connect:async()=>{
    const c=await config.connect(),n=connections;
    return {...c,async query(sql,params){
     const result=await c.query(sql,params);
     if(n!==stage||sql!=='commit')return result;
     if(fault==='throw')throw Error('private commit acknowledgement detail');
     if(fault==='missing')return undefined;
     return {command:'ROLLBACK'};
    }};
   }
  });
  await httpResult(uncertain,httpRequest(),503,stage===1?'unavailable':'outcome_unconfirmed');
  assert.equal(connections,stage);
  assert.equal(calls.filter(c=>c.sql==='commit').length,stage);
  assert.equal(calls.at(-1).sql,'commit');
  assert.ok(!calls.some(c=>c.sql==='rollback'));
  assert.equal(calls.filter(c=>c.sql.includes('review_admit_candidate_alert()')).length,1);
  assert.equal(calls.filter(c=>c.sql.includes('review_reserve_candidate_alert(')).length,stage-1);
  assert.deepEqual(releases,stage===1?[true]:[false,true]);
 }
}
console.log('PASS candidate uncertain COMMIT boundary: admission and reservation denial, no SQL after non-confirming commit, destructive disposal, no retry or refund');

 // B03-V: late COMMIT fulfillment or rejection must not revive SQL.
for(const stage of [1,2]){
 reset();
 let finish;
 const bounded=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true,
  connect:async()=>{
   const c=await config.connect(),n=connections;
   return {...c,async query(sql,params){
    const result=await c.query(sql,params);
    if(n!==stage||sql!=='commit')return result;
    return new Promise((resolve,reject)=>{finish=stage===1?()=>resolve(result):()=>reject(Error('private late COMMIT detail'));});
   }};
  }
 });
 await httpResult(bounded,httpRequest(),503,stage===1?'unavailable':'outcome_unconfirmed');
 assert.equal(connections,stage);assert.equal(calls.at(-1).sql,'commit');
 assert.equal(calls.filter(c=>c.sql==='commit').length,stage);
 assert.ok(!calls.some(c=>c.sql==='rollback'));
 assert.deepEqual(releases,stage===1?[true]:[false,true]);
 const before=calls.length;assert.equal(typeof finish,'function');finish();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,before);assert.equal(connections,stage);
 assert.deepEqual(releases,stage===1?[true]:[false,true]);
}
console.log('PASS bounded COMMIT acknowledgement: both stages, late fulfillment and rejection isolated, no SQL or retry');

// B03-W04: control/readback deadlines must terminate SQL on the affected
// connection. A late acknowledgement cannot resume either HTTP stage.
for(const [boundary,stage,scenario,expectedCommits] of [
 ['initial',1,'normal',0],['begin',1,'normal',0],
 ['postcommit',1,'normal',1],['rollback',1,'lateRevocation',0],
 ['postcommit',2,'normal',2]
]){
 reset(scenario);
 let finish,terminalSql;
 const bounded=createDurableCandidateReservationReview({...config,origin:reviewOrigin,enabled:true,
  connect:async()=>{
   const c=await config.connect(),n=connections;let reads=0;
   return {...c,async query(sql,params){
    const result=await c.query(sql,params);
    const pool=sql.includes(' as pool_clean,');
    if(pool)reads++;
    const match=boundary==='initial'?pool&&reads===1:boundary==='postcommit'?pool&&reads===2:boundary==='begin'?sql.startsWith('begin'):sql==='rollback';
    if(n!==stage||!match)return result;
    terminalSql=sql;
    return new Promise((resolve,reject)=>{finish=boundary==='begin'||stage===2?()=>reject(Error('private late control detail')):()=>resolve(result);});
   }};
  }
 });
 await httpResult(bounded,httpRequest(),503,stage===2?'outcome_unconfirmed':'unavailable');
 assert.equal(typeof finish,'function');
 assert.equal(connections,stage);
 assert.equal(calls.at(-1).sql,terminalSql);
 assert.equal(calls.filter(c=>c.sql==='commit').length,expectedCommits);
 assert.equal(calls.filter(c=>c.sql==='rollback').length,boundary==='rollback'?1:0);
 assert.equal(calls.filter(c=>c.sql.includes('review_reserve_candidate_alert(')).length,stage-1);
 assert.deepEqual(releases,stage===1?[true]:[false,true]);
 const before=calls.length;finish();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,before);assert.equal(connections,stage);
 assert.deepEqual(releases,stage===1?[true]:[false,true]);
}
console.log('PASS bounded candidate control and readback: initial, BEGIN, ROLLBACK and both postcommit stages, late settlement isolated, no retry or subsequent SQL');
