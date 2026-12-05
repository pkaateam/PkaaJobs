import assert from 'node:assert/strict';
import {founderQuotationFilters,formatFounderQuotationSummary} from '../server/proposals/telegram-founder-quotation-summary.mjs';
const businessId=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const trendClock=()=>Date.parse('2026-12-05T08:00:00Z');
const {createFounderQuotationSnapshotReader}=await import('../server/proposals/telegram-founder-quotation-adapter.mjs');
const founderActor=businessId(700),founderSession=businessId(701),founderCredential='synthetic.founder.credential';
const dailyFilters=founderQuotationFilters('day',trendClock());
let adapterMode='normal',adapterConnections=0,adapterCredentials=0,adapterQueries=[],adapterReleases=[];
const currentRow={cohort:'current',id:businessId(710),company_id:businessId(711),plan_id:'featured-weekly',status:'quote_review',created_at:'2026-12-04T00:00:00.000000Z',privateNote:'PRIVATE'};
const priorRow={...currentRow,cohort:'previous',id:businessId(712),created_at:'2026-12-03T00:00:00.000000Z'};
const adapterConfig={founderId:founderActor,now:trendClock,getCredential:async()=>{adapterCredentials++;return founderCredential;},verifyCredential:async supplied=>{
 assert.equal(supplied,founderCredential);
 return {sub:adapterMode==='wrongFounder'?businessId(799):founderActor,session_id:founderSession,role:'authenticated',is_anonymous:false,exp:trendClock()/1000+60};
},connect:async()=>{
 const connection=++adapterConnections;let checks=0;
 return {query:async(sql,p=[])=>{
  adapterQueries.push(sql);
  if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
  if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
  if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
  if(sql.startsWith('select set_config'))return {rows:[{}]};
  if(sql.startsWith('select id from auth.users'))return {rows:[{id:founderActor}]};
  if(sql.startsWith('select id from auth.sessions'))return {rows:adapterMode==='noSession'?[]:[{id:founderSession}]};
  if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor:founderActor,active:true,administrator:adapterMode!=='denied'&&!(adapterMode==='revoked'&&connection===2&&checks===2)}]};}
  if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:adapterMode!=='limited'}]};
  if(sql.startsWith('select id,company_id,plan_id,status,')){
   const start=Date.parse(p[0]),end=Date.parse(p[1]);
   return {rows:[currentRow,priorRow].filter(r=>Date.parse(r.created_at)>=start&&Date.parse(r.created_at)<end)};
  }
  if(sql.startsWith("select * from (select 'current'")){
   assert.deepEqual(p,['2026-12-03T17:00:00.000Z','2026-12-04T17:00:00.000Z','2026-12-02T17:00:00.000Z','2026-12-03T17:00:00.000Z']);
   assert.equal(sql.split('limit 10001').length,3);
   return {rows:adapterMode==='duplicate'?[currentRow,{...priorRow,id:currentRow.id}]:adapterMode==='outside'?[{...currentRow,created_at:priorRow.created_at}]:adapterMode==='overflow'?Array.from({length:10001},(_,i)=>({...currentRow,id:businessId(10000+i)})):adapterMode==='unknownCohort'?[{...currentRow,cohort:'other'}]:[currentRow,priorRow]};
  }
  throw Error('Unexpected SQL');
 },release:async destroy=>adapterReleases.push(destroy)};
}};
assert.deepEqual(await createFounderQuotationSnapshotReader(adapterConfig)(dailyFilters),{complete:false});assert.equal(adapterCredentials,0);
const adapterReader=createFounderQuotationSnapshotReader({...adapterConfig,enabled:true});
assert.deepEqual(await adapterReader({...dailyFilters,current:{...dailyFilters.current,startDate:'2026-12-01'}}),{complete:false});assert.equal(adapterCredentials,0);
const adapterResult=await adapterReader(dailyFilters);
assert.equal(adapterResult.complete,true);assert.equal(adapterResult.current.requestCount,1);assert.equal(adapterResult.previous.requestCount,1);assert.equal(adapterConnections,2);
assert.doesNotMatch(JSON.stringify(adapterResult),/PRIVATE/);assert.ok(!JSON.stringify(adapterResult).includes(currentRow.company_id));assert.equal(adapterQueries.filter(s=>s.startsWith("select * from (select 'current'")).length,1);
for(const [failure,expected] of [['wrongFounder',0],['denied',1],['limited',1],['noSession',2],['revoked',2],['duplicate',2],['outside',2],['overflow',2],['unknownCohort',2]]){
 adapterMode=failure;adapterConnections=0;adapterQueries=[];adapterReleases=[];
 assert.deepEqual(await adapterReader(dailyFilters),{complete:false});assert.equal(adapterConnections,expected);
 if(expected===2){assert.equal(adapterQueries.at(-1),'rollback');assert.equal(adapterReleases.at(-1),true);}
}

adapterMode='normal';adapterConnections=0;
const snapshot=await adapterReader(dailyFilters);
assert.equal(snapshot.complete,true);
assert.match(formatFounderQuotationSummary(snapshot,{filters:dailyFilters}),/Quotation requests: 1/);
assert.doesNotMatch(formatFounderQuotationSummary(snapshot,{filters:dailyFilters}),/PRIVATE/);
assert.equal(adapterConnections,2);
console.log('PASS RC04 founder quotation snapshot and summary, authorization, failure boundaries and no private fields');
