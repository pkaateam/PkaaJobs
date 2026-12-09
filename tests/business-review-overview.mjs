import assert from 'node:assert/strict';
import {buildBusinessReview as overview,exportBusinessReviewCsv as csv} from '../server/proposals/business-review-overview.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor={id:id(1),verified:true,active:true,role:'admin'};
const records=[{id:id(2),provider:'fixture-a',reference:'PRIVATE-REF',currency:'USD',amount:'0.10',status:'paid',payer_id:'PRIVATE-PAYER',note:'=FORMULA()'},{id:id(3),provider:'fixture-a',reference:'PRIVATE-REF2',currency:'USD',amount:'0.20',status:'paid'},{id:id(4),provider:'fixture-b',reference:'PRIVATE-KHR',currency:'KHR',amount:'4000',status:'pending'}];
const statements=[{provider:'fixture-a',reference:'PRIVATE-REF',currency:'USD',amount:'0.1',status:'settled'}];
const args={actor,records,statements,complete:true};
const result=overview(args);
assert.equal(result.financial.recordCount,3);assert.equal(result.financial.currencies[1].statuses.paid.recordedAmount,'0.30');
assert.equal(result.reconciliation.recordCount,3);assert.deepEqual(result.reconciliation.dispositions,{recorded_paid_match:1,missing_statement:2});
assert.equal(result.reconciliation.manualReviewRequired,true);assert.equal(result.paymentActionsEnabled,false);
assert.ok(result.services.every(p=>p.checkoutEnabled===false&&p.automaticActivation===false));
const file=csv(args);
assert.equal(file.filename,'pkaajobs-business-review.csv');assert.equal(file.contentType,'text/csv; charset=utf-8');assert.equal(file.recordCount,3);
assert.ok(file.content.includes('recorded_payment_status,USD,paid,2,0.30'));
assert.ok(file.content.includes('recorded_payment_status,KHR,pending,1,4000.00'));
assert.ok(file.content.includes('reconciliation_review,,missing_statement,2,'));
assert.ok(file.content.includes('review_only_not_settlement_or_recognized_revenue'));
for(const privateValue of ['PRIVATE','FORMULA',id(1),id(2)]){assert.ok(!file.content.includes(privateValue));assert.ok(!JSON.stringify(result).includes(privateValue));}
for(const bad of [{...args,complete:false},{...args,actor:{...actor,active:false}},{...args,actor:{...actor,role:'employer'}},{...args,records:[records[0],records[0]]}]){assert.throws(()=>overview(bad));assert.throws(()=>csv(bad));}
assert.equal(csv({...args,records:[],statements:[]}).recordCount,0);
console.log('PASS integrated business review, currency-separated totals, reconciliation counts, administrator gate and privacy-minimized CSV export');

import {createBusinessReviewHandler} from '../server/proposals/business-review-http.mjs';
const origin='https://fixture.example.invalid',token='synthetic.fixture.token';
let admission={actorId:actor.id,allowed:true},snapshot=args,authCalls=0,readCalls=0,authFail=false,readFail=false;
const config={origin,authorizeRequest:async credential=>{assert.equal(credential,token);authCalls++;if(authFail)throw Error('private auth');return admission;},readSnapshot:async(credential,actorId)=>{assert.equal(credential,token);assert.equal(actorId,actor.id);readCalls++;if(readFail)throw Error('private database');return snapshot;}};
const req=(path='/business-review',method='POST',headers={},body)=>new Request(origin+path,{method,headers:{origin,authorization:'Bearer '+token,...headers},body});
const disabled=createBusinessReviewHandler(config);assert.equal((await disabled(req())).status,503);
const handler=createBusinessReviewHandler({...config,enabled:true});
for(const [request,status] of [[req('/business-review','GET'),405],[req('/business-review','POST',{origin:'https://foreign.invalid'}),403],[req('/business-review','POST',{authorization:'Bearer invalid'}),401],[req('/business-review?actor=forged'),400],[req('/business-review','POST',{},'{}'),400],[req('/unknown'),404]])assert.equal((await handler(request)).status,status);
for(const path of ['/business-review','/business-review/export'])assert.equal((await handler(new Request('https://foreign.invalid'+path,{method:'POST',headers:{origin,authorization:'Bearer '+token}}))).status,403);
assert.equal(authCalls,0);assert.equal(readCalls,0);
authFail=true;assert.equal((await handler(req())).status,403);authFail=false;
admission={actorId:actor.id,allowed:false};assert.equal((await handler(req())).status,429);assert.equal(readCalls,0);
admission={actorId:actor.id,allowed:true};
let response=await handler(req());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.deepEqual((await response.json()).review,result);
response=await handler(req('/business-review/export'));assert.equal(response.status,200);assert.equal(response.headers.get('content-disposition'),'attachment; filename="pkaajobs-business-review.csv"');assert.equal(await response.text(),file.content);
for(const bad of [{...args,complete:false},{...args,actor:{...actor,id:id(9)}},{...args,actor:{...actor,active:false}}]){snapshot=bad;response=await handler(req());assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});}
snapshot=args;readFail=true;response=await handler(req('/business-review/export'));assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});
console.log('PASS business review HTTP release gate, authorization, rate limit, snapshot identity and private CSV download');


 // Exercise every disposition and unmatched statement accounting.
const payment=(n,status='paid',currency='USD',amount='5.00',reference='ref-'+n)=>({id:id(n),provider:'fixture',reference,currency,amount,status});
const statement=(reference,status='settled',currency='USD',amount='5.00')=>({provider:'fixture',reference,currency,amount,status});
const fullDispositionRecords=[payment(10),payment(11),payment(12,'paid','USD','6.00'),payment(13,'refunded'),payment(14,'failed'),payment(15),payment(16),payment(17,'pending'),payment(18,'paid','USD','5.00','ref-10')];
const fullDispositionStatements=[statement('ref-10'),statement('ref-12'),statement('ref-13','refunded'),statement('ref-14','failed'),statement('ref-15','pending'),statement('ref-16'),statement('ref-17'),statement('orphan'),statement('orphan')];
const allArgs={actor,records:fullDispositionRecords,statements:fullDispositionStatements,complete:true};
const all=overview(allArgs);
assert.deepEqual(all.reconciliation.dispositions,{duplicate_reference:2,missing_statement:1,amount_or_currency_mismatch:1,refund_review:1,failure_review:1,settlement_pending:1,recorded_paid_match:1,settled_pending_review:1});
assert.equal(all.reconciliation.unmatchedStatementRows,2);
assert.equal(Object.values(all.reconciliation.dispositions).reduce((a,b)=>a+b,0),fullDispositionRecords.length);
const reversed={...allArgs,records:[...fullDispositionRecords].reverse(),statements:[...fullDispositionStatements].reverse()};
assert.equal(overview(reversed).reconciliation.snapshotFingerprint,all.reconciliation.snapshotFingerprint);
assert.equal(csv(reversed).content,csv(allArgs).content);
assert.ok(csv(allArgs).content.includes('reconciliation_review,,unmatched_statement_rows,2,'));
assert.ok(!csv(allArgs).content.includes('ref-10'));
for(const invalid of [
 {...allArgs,actor:{...actor,verified:false}},
 {...allArgs,actor:{...actor,id:'invalid'}},
 {...allArgs,records:[payment(20,'paid','EUR')]},
 {...allArgs,records:[payment(20,'paid','USD','1e3')]},
 {...allArgs,records:[payment(20,'paid','USD','0.00')]},
 {...allArgs,statements:[statement('=formula')]},
 {...allArgs,statements:[statement('ref-10','unknown')]},
 {...allArgs,configuration:{approvedPrices:[{planId:'featured-single',amount:'0.00',currency:'USD',revision:'test'}]}}
]){
 assert.throws(()=>overview(invalid));assert.throws(()=>csv(invalid));
}
console.log('PASS all reconciliation dispositions, unmatched statements, deterministic export and invalid-input rejection');


assert.deepEqual(result.reviewWorkload,{matchedRecords:1,recordsWithDiscrepancies:2,unmatchedStatementRows:0,hasDiscrepancies:true});
assert.deepEqual(all.reviewWorkload,{matchedRecords:1,recordsWithDiscrepancies:8,unmatchedStatementRows:2,hasDiscrepancies:true});
assert.deepEqual(overview({...args,records:[],statements:[]}).reviewWorkload,{matchedRecords:0,recordsWithDiscrepancies:0,unmatchedStatementRows:0,hasDiscrepancies:false});
assert.deepEqual(overview({...args,records:[records[0]],statements}).reviewWorkload,{matchedRecords:1,recordsWithDiscrepancies:0,unmatchedStatementRows:0,hasDiscrepancies:false});
assert.deepEqual(overview({...args,records:[],statements}).reviewWorkload,{matchedRecords:0,recordsWithDiscrepancies:0,unmatchedStatementRows:1,hasDiscrepancies:true});
assert.ok(csv(allArgs).content.includes('review_workload,,matchedRecords,1,'));
assert.ok(csv(allArgs).content.includes('review_workload,,recordsWithDiscrepancies,8,'));
console.log('PASS administrator review workload, empty and unmatched-only scopes, and aggregate export');


import {createIntegratedBusinessReview} from '../server/proposals/integrated-business-review.mjs';
const clock=Date.parse('2026-12-03T12:00:00Z');
let flow=[],disposed=[],connections=0,loads=0,mode='success';
const integratedConfig={origin,now:()=>clock,verifyCredential:async supplied=>{
 assert.equal(supplied,token);if(mode==='invalidToken')throw Error('Private token error');
 return {sub:actor.id,session_id:id(99),role:'authenticated',is_anonymous:false,exp:clock/1000+60};
},connect:async()=>{const connection=++connections;let checks=0;return {query:async(sql,params=[])=>{
 flow.push({connection,sql});
 if(sql==='begin'||sql==='commit'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:actor.id,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&connection===2&&checks===2)}]};}
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(params,[actor.id]);return {rows:[{id:actor.id}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(params,[id(99),actor.id]);return {rows:[{id:id(99)}]};}
 if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:mode!=='limited'}]};
 throw Error('Unexpected query');
 },release:async destroy=>disposed.push({connection,destroy})};},
 loadReviewScope:async()=>{loads++;if(mode==='readFailure')throw Error('Private database error');return {...allArgs,complete:mode!=='incomplete',records:mode==='invalid'?[payment(21,'paid','EUR')]:allArgs.records};}};
const resetIntegration=()=>{flow=[];disposed=[];connections=0;loads=0;};
assert.equal((await createIntegratedBusinessReview(integratedConfig)(req())).status,503);
assert.equal(connections,0);
const integrated=createIntegratedBusinessReview({...integratedConfig,enabled:true});
let integratedResponse=await integrated(req());
assert.equal(integratedResponse.status,200);assert.deepEqual((await integratedResponse.json()).review,all);
assert.equal(loads,1);assert.equal(connections,2);assert.deepEqual(disposed,[{connection:1,destroy:false},{connection:2,destroy:false}]);
resetIntegration();integratedResponse=await integrated(req('/business-review/export'));
assert.equal(integratedResponse.status,200);assert.equal(await integratedResponse.text(),csv(allArgs).content);
assert.equal(loads,1);
for(const [failure,status,count,expectedLoads] of [['invalidToken',403,0,0],['denied',403,1,0],['limited',429,1,0],['incomplete',503,2,1],['invalid',503,2,1],['readFailure',503,2,1],['revoked',503,2,1]]){
 resetIntegration();mode=failure;integratedResponse=await integrated(req());
 assert.equal(integratedResponse.status,status);assert.equal(connections,count);assert.equal(loads,expectedLoads);
 assert.ok(!(await integratedResponse.text()).includes('Private'));
 if(count===2){assert.equal(flow.at(-1).sql,'rollback');assert.equal(disposed.at(-1).destroy,true);}
}
console.log('PASS integrated business overview and CSV authorization, completeness, rate limits and late role recheck');
