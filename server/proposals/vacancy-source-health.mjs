// Read-only source health: own attempts and committed feed batches, not uptime or public jobs.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const states=['reserved','uncertain','recorded','empty'],outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const fresh=['expired','closing-soon','open-date'];
const count=v=>{if(typeof v==='string'&&/^\d+$/.test(v))v=Number(v);if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid count');return v;};
const sum=values=>{const n=values.reduce((a,b)=>a+b,0);if(!Number.isSafeInteger(n))throw Error('Invalid total');return n;};
export function validateSourceHealthFilter(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='from,sourceId,through'||typeof v.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(v.sourceId)||!day(v.from)||!day(v.through)||v.from>v.through||(Date.parse(v.through)-Date.parse(v.from))/86400000>365)throw Error('Invalid filter');
 return {sourceId:v.sourceId,from:v.from,through:v.through};
}
export function projectSourceHealth(r,input,asOf){
 const f=validateSourceHealthFilter(input);
 if(!day(asOf)||r?.source_id!==f.sourceId||!day(r.permission_through)||typeof r.import_allowed!=='boolean'||typeof r.feed_configured!=='boolean'||typeof r.retrieval_allowed!=='boolean'||!r.feed_configured&&r.retrieval_allowed)throw Error('Invalid source');
 const attempts=Object.fromEntries(states.map(k=>[k,count(r['attempt_'+k])]));
 const rows=Object.fromEntries(outcomes.map(k=>[k,count(r['row_'+k])]));
 const freshness=Object.fromEntries(fresh.map(k=>[k,count(r['fresh_'+k])]));
 const attemptTotal=sum(Object.values(attempts)),terminalAttempts=sum([attempts.recorded,attempts.empty]),rowTotal=sum(Object.values(rows)),batchTotal=count(r.batch_total);
 if(count(r.invalid_batches)!==0||rowTotal!==count(r.expected_rows)||sum(Object.values(freshness))!==rowTotal-rows.rejected||batchTotal>rowTotal||rowTotal>batchTotal*200||!Number.isSafeInteger(batchTotal*200))throw Error('Incomplete batch metrics');
 const cutoff=new Date(Date.parse(asOf)+30*86400000).toISOString().slice(0,10);
 const permissionStatus=r.permission_through<asOf?'expired':!r.import_allowed?'disabled':r.permission_through<=cutoff?'expiring-soon':'configured-enabled';
 return {...f,asOf,scope:'own-sync-attempts-and-committed-feed-rows',permissionThrough:r.permission_through,permissionStatus,importAllowed:r.import_allowed,feedConfigured:r.feed_configured,retrievalConfigured:r.retrieval_allowed,permissionIndependentlyVerified:false,attempts,attemptTotal,terminalAttempts,batchTotal,rows,rowTotal,freshness,closingSoonDays:7,publicationEnabled:false,retryAuthorized:false,mutated:false};
}
export function createVacancySourceHealth({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Source health unavailable');
  const f=validateSourceHealthFilter(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   const asOf=new Date(now()).toISOString().slice(0,10);
   // One snapshot. Attempts use UTC start date; batches use review date.
   // Separate cohorts, no attempt/batch count equality or uptime claim.
   const q=await db.query("with a as (select count(*) filter(where state='reserved') as attempt_reserved,count(*) filter(where state='uncertain') as attempt_uncertain,count(*) filter(where state='recorded') as attempt_recorded,count(*) filter(where state='empty') as attempt_empty from private.vacancy_sync_attempts where actor_id=$1::uuid and source_id=$2 and started_at>=($3::date::timestamp at time zone 'UTC') and started_at<(($4::date+1)::timestamp at time zone 'UTC')), b as (select batch_id,expected_rows from private.vacancy_import_batches where actor_id=$1::uuid and feed_source_id=$2 and review_date between $3::date and $4::date), per_batch as (select b.batch_id,b.expected_rows,count(r.row_index) as n,min(r.row_index) as lo,max(r.row_index) as hi,count(*) filter(where r.row_index is not null and ((r.outcome='rejected' and r.source_id is not null) or (r.outcome<>'rejected' and r.source_id is distinct from $2))) as invalid from b left join private.vacancy_import_review_rows r using(batch_id) group by b.batch_id,b.expected_rows), integrity as (select count(*) as batch_total,coalesce(sum(expected_rows),0) as expected_rows,count(*) filter(where n<>expected_rows or lo is distinct from 0 or hi is distinct from expected_rows-1 or invalid<>0) as invalid_batches from per_batch), quality as (select count(*) filter(where outcome='pending-review') as \"row_pending-review\",count(*) filter(where outcome='duplicate') as row_duplicate,count(*) filter(where outcome='conflict-review') as \"row_conflict-review\",count(*) filter(where outcome='possible-duplicate-review') as \"row_possible-duplicate-review\",count(*) filter(where outcome='rejected') as row_rejected,count(*) filter(where outcome<>'rejected' and closing_date<$5::date) as fresh_expired,count(*) filter(where outcome<>'rejected' and closing_date between $5::date and $5::date+7) as \"fresh_closing-soon\",count(*) filter(where outcome<>'rejected' and closing_date>$5::date+7) as \"fresh_open-date\" from b join private.vacancy_import_review_rows using(batch_id)) select s.source_id,s.permission_through::text,s.import_allowed,(f.source_id is not null) as feed_configured,coalesce(f.retrieval_allowed,false) as retrieval_allowed,a.*,integrity.*,quality.* from private.vacancy_import_sources s left join private.vacancy_import_feed_configs f using(source_id) cross join a cross join integrity cross join quality where s.source_id=$2",[actorId,f.sourceId,f.from,f.through,asOf]);
   if(q?.rows?.length!==1)throw Error('Source unavailable');
   return projectSourceHealth(q.rows[0],f,asOf);
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
