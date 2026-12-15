import assert from 'node:assert/strict';
import {summarizeSponsorshipRecords as report} from '../server/proposals/sponsorship-reporting.mjs';
const row=(n,amount,status='paid',currency='USD')=>({id:'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),amount,status,currency});
const options={complete:true};
const rows=[row(1,'0.10'),row(2,'0.20'),row(3,'12.50','pending'),row(4,'1.25','refunded'),row(5,'4000','paid','KHR'),row(6,'2','failed')];
const result=report(rows,options);
assert.equal(result.recordCount,6);
assert.deepEqual(result.currencies.map(x=>x.currency),['KHR','USD']);
const usd=result.currencies[1].statuses;
assert.deepEqual(usd.paid,{count:2,recordedAmount:'0.30'});
assert.deepEqual(usd.pending,{count:1,recordedAmount:'12.50'});
assert.deepEqual(usd.refunded,{count:1,recordedAmount:'1.25'});
assert.deepEqual(usd.failed,{count:1,recordedAmount:'2.00'});
assert.equal(result.currencies[0].statuses.paid.recordedAmount,'4000.00');
assert.equal(report([row(1,'999999999999.99'),row(2,'0.01')],options).currencies[0].statuses.paid.recordedAmount,'1000000000000.00');
assert.equal(report([],options).recordCount,0);
for(const value of [0.1,'-1','1e3','1.001','NaN','Infinity','01','1000000000000',' 1',null])assert.throws(()=>report([row(1,value)],options));
for(const records of [[row(1,'1'),row(1,'2')],[row(1,'1','settled')],[row(1,'1','paid','EUR')],[{...row(1,'1'),id:'invalid'}],[null],Array(10001).fill(row(1,'1'))])assert.throws(()=>report(records,options));
assert.throws(()=>report(rows));
assert.throws(()=>report(rows,{complete:false}));
assert.match(result.scope,/not bank reconciliation/);
const sanitized=report([{...row(1,'1'),transaction_reference:'private',payer_id:'private'}],options);
assert.ok(!JSON.stringify(sanitized).includes('private'));
console.log('PASS exact-decimal sponsorship status totals, currency separation, duplicate/invalid record rejection, completeness and identifier minimization');

import {createSponsorshipReportHandler} from '../server/proposals/sponsorship-reporting-http.mjs';
const origin='https://fixture.example.invalid',actor='00000000-0000-0000-0000-000000000123',token='synthetic.fixture.token';
let authorized=0,reads=0,admission={actorId:actor,allowed:true},snapshot={actorId:actor,complete:true,rows},failAuth=false,failRead=false;
const config={origin,authorizeRequest:async credential=>{assert.equal(credential,token);authorized++;if(failAuth)throw Error('private auth error');return admission;},readSnapshot:async(credential,id)=>{assert.equal(credential,token);assert.equal(id,actor);reads++;if(failRead)throw Error('private database error');return snapshot;}};
const request=(method='POST',headers={},suffix='',body)=>new Request(origin+'/report'+suffix,{method,headers:{origin,authorization:'Bearer '+token,...headers},body});
const disabled=createSponsorshipReportHandler(config);
assert.equal((await disabled(request())).status,503);assert.equal(authorized,0);assert.equal(reads,0);
const handler=createSponsorshipReportHandler({...config,enabled:true});
for(const [req,code] of [[request('GET'),405],[request('POST',{origin:'https://foreign.invalid'}),403],[request('POST',{authorization:'Bearer invalid'}),401],[request('POST',{},'?actorId='+actor),400],[request('POST',{},'', '{}'),400]])assert.equal((await handler(req)).status,code);
assert.equal(authorized,0);assert.equal(reads,0);
failAuth=true;assert.equal((await handler(request())).status,403);failAuth=false;
admission={actorId:actor,allowed:false};assert.equal((await handler(request())).status,429);
admission={actorId:'invalid',allowed:true};assert.equal((await handler(request())).status,403);assert.equal(reads,0);
admission={actorId:actor,allowed:true};
let response=await handler(request());assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
assert.equal(response.headers.get('vary'),'Origin, Authorization');
assert.deepEqual((await response.json()).report,result);
for(const invalid of [{...snapshot,complete:false},{...snapshot,actorId:'foreign'},{...snapshot,rows:[row(1,'1'),row(1,'2')]}]){snapshot=invalid;response=await handler(request());assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});}
failRead=true;response=await handler(request());assert.equal(response.status,503);assert.deepEqual(await response.json(),{status:'unavailable'});
console.log('PASS disabled report release gate, strict origin, verified admission, rate limit, actor-bound snapshot, sanitized failure and no-cache reporting');


import {createSponsorshipSnapshotReader} from '../server/proposals/sponsorship-snapshot-reader.mjs';
const now=Date.parse('2026-12-03T12:00:00Z');
let commands=[],released=[],connectCount=0,checks=0,mode='ok';
const adapterConfig={connect:async()=>{connectCount++;return {query:async(sql)=>{
 commands.push(sql);
 if(sql==='begin'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql==='commit')return {command:mode==='commit'?'ROLLBACK':'COMMIT'};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:mode!=='denied'&&!(mode==='late'&&checks===2)}]};}
 if(sql.startsWith('select id, amount::text')){if(mode==='read')throw Error('private failure');return {rows:mode==='overflow'?Array(10001).fill(rows[0]):mode==='invalid'?[row(1,0.1)]:rows.map(r=>({...r,payer_id:'PRIVATE'}))};}
 throw Error('Unexpected query');
 },release:async destroy=>released.push(destroy)};},verifyCredential:async supplied=>{assert.equal(supplied,token);return {sub:actor,session_id:rows[0].id,role:'authenticated',is_anonymous:false,exp:now/1000+60};},now:()=>now};
await assert.rejects(()=>createSponsorshipSnapshotReader(adapterConfig)(token,actor));assert.equal(connectCount,0);
const reader=createSponsorshipSnapshotReader({...adapterConfig,enabled:true});
const read=await reader(token,actor);assert.deepEqual(read,{actorId:actor,complete:true,rows});assert.deepEqual(released,[false]);assert.equal(commands.at(-1),'commit');
assert.ok(!commands.some(sql=>/^(insert|update|delete) /i.test(sql)));
for(const scenario of ['denied','late','overflow','invalid','read','commit']){
 mode=scenario;commands=[];released=[];checks=0;
 await assert.rejects(()=>reader(token,actor));
 assert.deepEqual(released,[true]);assert.equal(commands.at(-1),'rollback');
 if(scenario==='denied')assert.ok(!commands.some(sql=>sql.startsWith('select id, amount::text')));
}
console.log('PASS verified sponsorship snapshot, bounded reads, exact decimals, role recheck, rollback and connection quarantine');


import {createIntegratedSponsorshipReport} from '../server/proposals/integrated-sponsorship-report.mjs';
let flow=[],disposals=[],connections=0,scenario='success';
const integrationConfig={origin,now:()=>now,verifyCredential:async supplied=>{
 assert.equal(supplied,token);if(scenario==='invalidToken')throw Error('Invalid credential');
 return {sub:actor,session_id:rows[0].id,role:'authenticated',is_anonymous:false,exp:now/1000+60};
},connect:async()=>{const connection=++connections;return {query:async(sql,params=[])=>{
 flow.push({connection,sql});
 if(sql==='begin'||sql==='commit'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,administrator:scenario!=='nonAdmin'&&!(scenario==='revoked'&&connection===2)}]};
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(params,[actor]);return {rows:[{id:actor}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(params,[rows[0].id,actor]);return {rows:[{id:rows[0].id}]};}
 if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:scenario!=='limited'}]};
 if(sql.startsWith('select id, amount::text'))return {rows:rows.map(r=>({...r,payer_id:'PRIVATE-PAYER'}))};
 throw Error('Unexpected query');
 },release:async destroy=>disposals.push({connection,destroy})};}};
const integratedRequest=(path='/business/sponsorship-report',headers={})=>new Request(origin+path,{method:'POST',headers:{origin,authorization:'Bearer '+token,...headers}});
const integratedDisabled=createIntegratedSponsorshipReport(integrationConfig);
assert.equal((await integratedDisabled(integratedRequest())).status,503);assert.equal(connections,0);
const integrated=createIntegratedSponsorshipReport({...integrationConfig,enabled:true});
assert.equal((await integrated(integratedRequest('/unknown'))).status,404);
assert.equal((await integrated(integratedRequest(undefined,{origin:'https://foreign.invalid'}))).status,403);
assert.equal(connections,0);
let integratedResponse=await integrated(integratedRequest());
assert.equal(integratedResponse.status,200);assert.deepEqual((await integratedResponse.json()).report,result);
assert.equal(connections,2);assert.deepEqual(disposals,[{connection:1,destroy:false},{connection:2,destroy:false}]);
assert.ok(flow.findIndex(x=>x.sql.startsWith('select private.consume_account_access_rate_limit'))<flow.findIndex(x=>x.sql.startsWith('select id, amount::text')));
for(const [failure,status,expectedConnections] of [['invalidToken',403,0],['nonAdmin',403,1],['limited',429,1],['revoked',503,2]]){
 scenario=failure;flow=[];disposals=[];connections=0;
 integratedResponse=await integrated(integratedRequest());
 assert.equal(integratedResponse.status,status);assert.equal(connections,expectedConnections);
 assert.ok(!flow.some(x=>x.sql.startsWith('select id, amount::text')));
 assert.ok(!(await integratedResponse.text()).includes('PRIVATE'));
}
console.log('PASS integrated sponsorship reporting, verified admission, rate limiting, role revocation and default release gate');

import {summarizeSponsorshipPeriods} from '../server/proposals/sponsorship-reporting.mjs';
const dated=[
 {...row(101,'0.10'),createdAt:'2026-12-31T23:59:59.999999Z'},
 {...row(102,'0.20'),createdAt:'2026-12-31T00:00:00.000Z'},
 {...row(103,'4000','paid','KHR'),createdAt:'2027-01-01T00:00:00.000000Z'},
 {...row(104,'5.00','pending'),createdAt:'2026-11-30T12:00:00.000Z'}
];
const daily=summarizeSponsorshipPeriods(dated,{complete:true,granularity:'day'});
assert.deepEqual(daily.periods.map(p=>p.period),['2026-11-30','2026-12-31','2027-01-01']);
assert.deepEqual(daily.periods[1].currencies[0].statuses.paid,{count:2,recordedAmount:'0.30'});
assert.equal(daily.periods[2].currencies[0].currency,'KHR');
assert.equal(daily.timeZone,'UTC');assert.equal(daily.paymentActionsEnabled,false);assert.equal(daily.dateBasis,'record_created_at');
const monthly=summarizeSponsorshipPeriods(dated,{complete:true});
assert.deepEqual(monthly.periods.map(p=>p.period),['2026-11','2026-12','2027-01']);
const yearly=summarizeSponsorshipPeriods(dated,{complete:true,granularity:'year'});
assert.deepEqual(yearly.periods.map(p=>[p.period,p.recordCount]),[['2026',3],['2027',1]]);
assert.deepEqual(summarizeSponsorshipPeriods([...dated].reverse(),{complete:true,granularity:'year'}),yearly);
assert.deepEqual(summarizeSponsorshipPeriods([],{complete:true}).periods,[]);
assert.throws(()=>summarizeSponsorshipPeriods(dated));
assert.throws(()=>summarizeSponsorshipPeriods(dated,{complete:true,granularity:'week'}));
assert.throws(()=>summarizeSponsorshipPeriods([...dated,dated[0]],{complete:true}));
for(const createdAt of [undefined,'2026-02-30T00:00:00.000Z','2026-12-31T24:00:00.000Z','2026-12-31T23:59:59+07:00','2026-12-31'])assert.throws(()=>summarizeSponsorshipPeriods([{...dated[0],createdAt}],{complete:true}));
assert.ok(!JSON.stringify(yearly).includes(dated[0].id));
console.log('PASS UTC period reporting, exact decimals, year boundaries, currency separation and invalid record rejection');

import {createIntegratedSponsorshipPeriods} from '../server/proposals/integrated-sponsorship-report.mjs';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
let periodConnections=0,periodQueries=[],periodMode='ok';
const periodConfig={...integrationConfig,connect:async()=>{periodConnections++;return {query:async(sql,params=[])=>{
 periodQueries.push(sql);
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
 if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()'))return {rows:[{actor,active:true,administrator:true}]};
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(params,[actor]);return {rows:[{id:actor}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(params,[rows[0].id,actor]);return {rows:[{id:rows[0].id}]};}
 if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:true}]};
 if(sql.startsWith('select id, amount::text')){
  assert.match(sql,/created_at at time zone 'UTC'/);
  return {rows:dated.map(({createdAt,...row})=>({...row,created_at:periodMode==='invalid'?'bad':createdAt,payer_id:'PRIVATE-PAYER'}))};
 }
 throw Error('Unexpected SQL');
 },release:async()=>{}};}};
scenario='success';
const periodRequest=(kind='month',urlOrigin=origin)=>new Request(urlOrigin+'/business/sponsorship-report/'+kind,{method:'POST',headers:{origin,authorization:'Bearer '+token}});
assert.equal((await createIntegratedSponsorshipPeriods(periodConfig)(periodRequest())).status,503);
assert.equal((await createBusinessAdministrationRouter({...periodConfig,enabled:true,features:{}})(periodRequest())).status,503);
const periodRouter=createBusinessAdministrationRouter({...periodConfig,enabled:true,features:{sponsorshipPeriods:true}});
assert.equal((await periodRouter(periodRequest('month','https://foreign.invalid'))).status,403);
assert.equal((await periodRouter(periodRequest('week'))).status,404);
assert.equal((await periodRouter(integratedRequest())).status,503);
assert.equal(periodConnections,0);
for(const granularity of ['day','month','year']){
 const response=await periodRouter(periodRequest(granularity));assert.equal(response.status,200);
 const body=await response.json();assert.deepEqual(body.report,summarizeSponsorshipPeriods(dated,{complete:true,granularity}));
 assert.ok(!JSON.stringify(body).includes('PRIVATE-PAYER'));
}
assert.equal(periodConnections,6);assert.ok(!periodQueries.some(sql=>/^(insert|update|delete) /i.test(sql)));
periodMode='invalid';assert.equal((await periodRouter(periodRequest())).status,503);assert.equal(periodQueries.at(-1),'rollback');
console.log('PASS integrated sponsorship period routes, independent release gate, exact UTC totals and private field minimization');
