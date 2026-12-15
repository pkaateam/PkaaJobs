// Historical import activity, not labour demand or a forecast.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {occupationCatalog,classifyVacancyFields} from './vacancy-classification.mjs';
import {provinceCatalog,classifyImportLocation} from './vacancy-location-coverage.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const count=v=>{if(typeof v==='string'&&/^\d+$/.test(v))v=Number(v);if(!Number.isSafeInteger(v)||v<1)throw Error('Invalid count');return v;};
export function summarizeImportTrends(groups,from,through){
 if(!day(from)||!day(through)||from>through||!Array.isArray(groups)||groups.length>10000)throw Error('Incomplete trend scope');
 const start=Date.parse(from),end=Date.parse(through);
 if((end-start)/86400000>=366)throw Error('Date range exceeds 366 days');
 const days=new Map();for(let ms=start;ms<=end;ms+=86400000)days.set(new Date(ms).toISOString().slice(0,10),0);
 const occupations=Object.fromEntries(occupationCatalog.map(k=>[k,0])),provinces=Object.fromEntries(provinceCatalog.map(k=>[k,0]));
 const seen=new Set();let total=0,unknownOccupation=0,unknownLocation=0;
 for(const row of groups){
  if(!days.has(row?.review_date)||typeof row.title!=='string'||typeof row.location!=='string'||row.title.length>400||row.location.length>400)throw Error('Invalid trend group');
  const key=JSON.stringify([row.review_date,row.title,row.location]);if(seen.has(key))throw Error('Repeated trend group');seen.add(key);
  const n=count(row.total);total+=n;if(!Number.isSafeInteger(total))throw Error('Invalid total');
  days.set(row.review_date,days.get(row.review_date)+n);
  const c=classifyVacancyFields({title:row.title}).category.value,p=classifyImportLocation(row.location).province;
  if(c)occupations[c]+=n;else unknownOccupation+=n;
  if(p)provinces[p]+=n;else unknownLocation+=n;
 }
 return {from,through,total,series:[...days].map(([date,records])=>({date,records})),occupations,provinces,unknownOccupation,unknownLocation,scope:'private-new-import-candidates-by-review-date',forecastAvailable:false,industryCoverageAvailable:false,skillsDemandAvailable:false,salaryCoverageAvailable:false,employmentCoverageAvailable:false,publicationEnabled:false,mutated:false};
}
export function createVacancyTrendReport({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true)throw Error('Trend report unavailable');
  if(!id(actorId)||!input||Object.keys(input).sort().join(',')!=='from,through'||!day(input.from)||!day(input.through)||input.from>input.through||(Date.parse(input.through)-Date.parse(input.from))/86400000>=366||input.through>new Date(now()).toISOString().slice(0,10))throw Error('Invalid date scope');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // One statement; current review decisions applied retrospectively.
    // Zero means no matching recorded rows, not zero labour demand.
    const q=await db.query("select b.review_date::text,r.title,r.location,count(*) as total from private.vacancy_import_review_rows r join private.vacancy_import_batches b using(batch_id) left join private.vacancy_import_review_events e on e.batch_id=r.batch_id and e.row_index=r.row_index where r.outcome='pending-review' and (e.decision is null or e.decision='retain-for-draft') and b.review_date between $1::date and $2::date group by b.review_date,r.title,r.location order by b.review_date,r.title,r.location limit 10001",[input.from,input.through]);
    return summarizeImportTrends(q?.rows,input.from,input.through);
   });committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
