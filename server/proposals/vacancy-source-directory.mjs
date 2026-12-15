// Private source directory; configured permission is not proof of legal rights.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function validateSourceFilter(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['cursor','limit'].includes(k)))throw Error('Invalid filter');
 const {cursor=null,limit=25}=input;if(cursor!==null&&!source(cursor)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid filter');return {cursor,limit};
}
export function projectSourcePage(rows,input,asOf){
 const {cursor,limit}=validateSourceFilter(input);
 if(!day(asOf)||!Array.isArray(rows)||rows.length>limit+1)throw Error('Incomplete source page');
 const cutoff=new Date(Date.parse(asOf)+30*86400000).toISOString().slice(0,10);let prev=cursor;
 const records=rows.map(r=>{
  if(!source(r?.source_id)||prev!==null&&r.source_id<=prev||!day(r.permission_through)||typeof r.import_allowed!=='boolean'||typeof r.feed_configured!=='boolean'||typeof r.retrieval_allowed!=='boolean'||!r.feed_configured&&r.retrieval_allowed)throw Error('Invalid source');
  let url;try{url=new URL(r.origin);}catch{throw Error('Invalid origin');}
  if(url.protocol!=='https:'||url.origin!==r.origin||url.username||url.password)throw Error('Invalid origin');
  prev=r.source_id;
  const permissionStatus=r.permission_through<asOf?'expired':!r.import_allowed?'disabled':r.permission_through<=cutoff?'expiring-soon':'configured-enabled';
  return {sourceId:r.source_id,origin:r.origin,permissionThrough:r.permission_through,importAllowed:r.import_allowed,permissionStatus,feedConfigured:r.feed_configured,retrievalConfigured:r.retrieval_allowed,permissionIndependentlyVerified:false};
 });
 const page=records.slice(0,limit);
 return {asOf,expiryWarningDays:30,records:page,nextCursor:records.length>limit?page.at(-1).sourceId:null,scope:'private-source-configuration',publicationEnabled:false};
}
export function createVacancySourceDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input={})=>{
  if(enabled!==true)throw Error('Source directory unavailable');
  if(!id(actorId))throw Error('Invalid actor');
  const filter=validateSourceFilter(input),client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   const asOf=new Date(now()).toISOString().slice(0,10);
   const q=await db.query('select s.source_id,s.origin,s.permission_through::text,s.import_allowed,(f.source_id is not null) as feed_configured,coalesce(f.retrieval_allowed,false) as retrieval_allowed from private.vacancy_import_sources s left join private.vacancy_import_feed_configs f using(source_id) where ($1::text is null or s.source_id collate "C" > $1::text collate "C") order by s.source_id collate "C" limit $2',[filter.cursor,filter.limit+1]);
   return projectSourcePage(q?.rows,filter,asOf);
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
