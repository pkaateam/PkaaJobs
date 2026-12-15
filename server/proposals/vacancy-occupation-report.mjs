// Inactive title coverage report: existing import schema has titles only.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {summarizeTitleCoverage} from './vacancy-classification.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function createVacancyOccupationReport({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async (credential,actorId,filter={})=>{
  if(enabled!==true)throw Error('Occupation report unavailable');
  if(!id(actorId)||!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['from','through'].includes(k)))throw Error('Invalid filter');
  const {from=null,through=null}=filter;
  if(from!==null&&!day(from)||through!==null&&!day(through)||from&&through&&from>through)throw Error('Invalid dates');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    const q=await db.query("select r.title,count(*) as total from private.vacancy_import_review_rows r join private.vacancy_import_batches b using(batch_id) left join private.vacancy_import_review_events e on e.batch_id=r.batch_id and e.row_index=r.row_index where r.outcome='pending-review' and (e.decision is null or e.decision='retain-for-draft') and ($1::date is null or b.review_date >= $1) and ($2::date is null or b.review_date <= $2) group by r.title order by r.title limit 10001",[from,through]);
    return {...summarizeTitleCoverage(q?.rows),from,through,mutated:false};
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
