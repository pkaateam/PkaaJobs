// Private import freshness report. No expiry mutation or public vacancy access.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const states=['expired','permission-blocked','review-rejected','duplicate-or-conflict','closing-soon','open-date'];
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const count=v=>{if(typeof v==='string'&&/^\d+$/.test(v))v=Number(v);if(!Number.isSafeInteger(v)||v<0)throw Error('Invalid count');return v;};
export function createVacancyFreshnessReport({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async (credential,actorId,filter={})=>{
  if(enabled!==true)throw Error('Freshness report unavailable');
  if(!id(actorId)||!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['sourceId','from','through'].includes(k)))throw Error('Invalid filter');
  const {sourceId=null,from=null,through=null}=filter;
  if(sourceId!==null&&!source(sourceId)||from!==null&&!day(from)||through!==null&&!day(through)||from&&through&&from>through)throw Error('Invalid filter');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    const asOf=new Date(now()).toISOString().slice(0,10);
    // Single statement snapshot; mutually exclusive categories. Expiry uses
    // inclusive UTC closing dates. Rejected imports have no retained vacancy
    // or source fields and are intentionally excluded from this report.
    const q=await db.query("with classified as (select case when r.closing_date < $1::date then 'expired' when s.source_id is null or s.import_allowed is distinct from true or s.permission_through < $1::date then 'permission-blocked' when e.decision='reject' then 'review-rejected' when r.outcome in ('duplicate','conflict-review','possible-duplicate-review') or e.decision='confirm-duplicate' then 'duplicate-or-conflict' when r.closing_date <= $1::date+7 then 'closing-soon' else 'open-date' end as state from private.vacancy_import_review_rows r join private.vacancy_import_batches b using(batch_id) left join private.vacancy_import_sources s on s.source_id=r.source_id left join private.vacancy_import_review_events e on e.batch_id=r.batch_id and e.row_index=r.row_index where r.outcome<>'rejected' and ($2::text is null or r.source_id=$2) and ($3::date is null or b.review_date >= $3) and ($4::date is null or b.review_date <= $4)) select state,count(*) as total from classified group by state",[asOf,sourceId,from,through]);
    if(!Array.isArray(q?.rows)||q.rows.length>states.length)throw Error('Invalid freshness results');
    const counts=Object.fromEntries(states.map(k=>[k,0])),seen=new Set();
    let total=0;
    for(const row of q.rows){if(!states.includes(row.state)||seen.has(row.state))throw Error('Invalid freshness state');seen.add(row.state);const n=count(row.total);counts[row.state]=n;total+=n;if(!Number.isSafeInteger(total))throw Error('Invalid total');}
    return {asOf,closingSoonDays:7,sourceId,from,through,counts,total,scope:'private-nonrejected-import-rows',publicationEnabled:false,mutated:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
