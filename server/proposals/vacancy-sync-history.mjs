// Disabled read-only history of committed feed batches, not an attempt log.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function validateSyncHistoryFilter(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['sourceId','from','through','cursor','limit'].includes(k)))throw Error('Invalid filter');
 const {sourceId,from,through,cursor=null,limit=25}=v;
 if(!source(sourceId)||!day(from)||!day(through)||from>through||(Date.parse(through)-Date.parse(from))/86400000>365||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid filter');
 if(cursor!==null&&(!exact(cursor,['day','batchId'])||!day(cursor.day)||cursor.day<from||cursor.day>through||!id(cursor.batchId)))throw Error('Invalid cursor');
 return {sourceId,from,through,cursor,limit};
}
const count=v=>{if(typeof v==='string'&&/^\d+$/.test(v))v=Number(v);if(!Number.isSafeInteger(v)||v<0||v>200)throw Error('Invalid count');return v;};
export function projectSyncHistory(rows,input){
 const f=validateSyncHistoryFilter(input);if(!Array.isArray(rows)||rows.length>f.limit+1)throw Error('Invalid rows');
 let prev=f.cursor;
 const records=rows.map(r=>{
  if(r.source_id!==f.sourceId||!id(r.batch_id)||!day(r.review_date)||r.review_date<f.from||r.review_date>f.through||prev&&(r.review_date>prev.day||r.review_date===prev.day&&r.batch_id>=prev.batchId))throw Error('Invalid batch order');
  const n=count(r.expected_rows),total=count(r.row_count);
  if(n<1||total!==n||r.min_index!==0||r.max_index!==n-1||count(r.invalid_source)!==0)throw Error('Incomplete batch');
  const counts=Object.fromEntries(outcomes.map(k=>[k,count(r[k])]));
  if(Object.values(counts).reduce((a,b)=>a+b,0)!==n)throw Error('Invalid outcomes');
  prev={day:r.review_date,batchId:r.batch_id};
  return {batchId:r.batch_id,reviewDate:r.review_date,rowCount:n,counts};
 });
 const page=records.slice(0,f.limit),last=page.at(-1),pageCounts=Object.fromEntries(outcomes.map(k=>[k,page.reduce((sum,r)=>sum+r.counts[k],0)]));
 return {sourceId:f.sourceId,from:f.from,through:f.through,records:page,pageCounts,nextCursor:records.length>f.limit?{day:last.reviewDate,batchId:last.batchId}:null,scope:'committed-private-feed-batches',attemptHistoryAvailable:false,publicationEnabled:false,retryAuthorized:false};
}
export function createVacancySyncHistory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true)throw Error('History unavailable');if(!id(actorId))throw Error('Invalid actor');
  const f=validateSyncHistoryFilter(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   // Single statement snapshot; bound batch count before grouping rows.
   const q=await db.query("with page as (select batch_id,feed_source_id,review_date,expected_rows from private.vacancy_import_batches where feed_source_id=$1 and review_date between $2::date and $3::date and ($4::date is null or (review_date,batch_id)<($4::date,$5::uuid)) order by review_date desc,batch_id desc limit $6) select b.batch_id,b.feed_source_id as source_id,b.review_date::text,b.expected_rows,count(r.row_index) as row_count,min(r.row_index) as min_index,max(r.row_index) as max_index,count(*) filter(where r.row_index is not null and ((r.outcome='rejected' and r.source_id is not null) or (r.outcome<>'rejected' and r.source_id is distinct from b.feed_source_id))) as invalid_source,count(*) filter(where r.outcome='pending-review') as \"pending-review\",count(*) filter(where r.outcome='duplicate') as duplicate,count(*) filter(where r.outcome='conflict-review') as \"conflict-review\",count(*) filter(where r.outcome='possible-duplicate-review') as \"possible-duplicate-review\",count(*) filter(where r.outcome='rejected') as rejected from page b left join private.vacancy_import_review_rows r using(batch_id) group by b.batch_id,b.feed_source_id,b.review_date,b.expected_rows order by b.review_date desc,b.batch_id desc",[f.sourceId,f.from,f.through,f.cursor?.day??null,f.cursor?.batchId??null,f.limit+1]);
   return projectSyncHistory(q?.rows,f);
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
