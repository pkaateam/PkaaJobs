// Inactive administrator geographic report. No public marketplace claims.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {summarizeImportCoverage} from './vacancy-location-coverage.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function createVacancyCoverageReport({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async (credential,actorId,filter={})=>{
  if(enabled!==true)throw Error('Coverage report unavailable');
  if(!id(actorId)||!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['from','through'].includes(k)))throw Error('Invalid filter');
  const {from=null,through=null}=filter;
  if(from!==null&&!day(from)||through!==null&&!day(through)||from&&through&&from>through)throw Error('Invalid dates');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Exclude validation rejects, exact duplicates, unresolved conflicts,
    // and review rejections. These remain import candidates, not live jobs.
    const q=await db.query("select r.location,count(*) as total from private.vacancy_import_review_rows r join private.vacancy_import_batches b using(batch_id) left join private.vacancy_import_review_events e on e.batch_id=r.batch_id and e.row_index=r.row_index where r.outcome='pending-review' and (e.decision is null or e.decision='retain-for-draft') and ($1::date is null or b.review_date >= $1) and ($2::date is null or b.review_date <= $2) group by r.location order by r.location limit 10001",[from,through]);
    return {...summarizeImportCoverage(q?.rows),from,through,scope:'private-new-import-candidate-location-labels',mutated:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
