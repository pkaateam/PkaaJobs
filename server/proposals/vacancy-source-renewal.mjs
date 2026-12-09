// Disabled permission renewal. Both source and feed must already be disabled.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const ref=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(v);
export function validateSourceRenewal(v){
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).sort().join(',')!=='confirmation,eventId,expectedThrough,permissionReference,permissionThrough,sourceId'||!id(v.eventId)||typeof v.sourceId!=='string'||!/^[a-z0-9][a-z0-9-]{0,99}$/.test(v.sourceId)||!day(v.expectedThrough)||!day(v.permissionThrough)||v.permissionThrough<=v.expectedThrough||!ref(v.permissionReference)||v.confirmation!==true)throw Error('Invalid renewal');
 return v;
}
export function createVacancySourceRenewal({enabled=false,connect,verifyCredential,verifyPermission,now=Date.now}={}){
 if([connect,verifyCredential,verifyPermission,now].some(f=>typeof f!=='function'))throw Error('Trusted renewal dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true||!id(actorId))throw Error('Renewal unavailable');validateSourceRenewal(input);
  const v=input,client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   await db.query('lock table private.vacancy_import_sources in share row exclusive mode');
   await db.query('lock table private.vacancy_import_feed_configs in share mode');
   const s=await db.query('select source_id,origin,permission_reference,permission_through::text,import_allowed from private.vacancy_import_sources where source_id=$1 for update',[v.sourceId]),old=s?.rows?.[0];
   if(s?.rows?.length!==1||old.source_id!==v.sourceId||old.import_allowed!==false||old.permission_through!==v.expectedThrough||!ref(old.permission_reference)||old.permission_reference===v.permissionReference)throw Error('Source must be disabled and current');
   const f=await db.query('select source_id,retrieval_allowed from private.vacancy_import_feed_configs where source_id=$1',[v.sourceId]);
   if(!Array.isArray(f?.rows)||f.rows.length>1||f.rows.length===1&&(f.rows[0].source_id!==v.sourceId||f.rows[0].retrieval_allowed!==false))throw Error('Feed must be disabled');
   const asOf=new Date(now()).toISOString().slice(0,10);
   if(v.permissionThrough<asOf||await verifyPermission({sourceId:v.sourceId,origin:old.origin,permissionReference:v.permissionReference,permissionThrough:v.permissionThrough,asOf})!==true)throw Error('Independent permission unconfirmed');
   if(v.permissionThrough<new Date(now()).toISOString().slice(0,10))throw Error('Permission expired');
   const changed=await db.query('update private.vacancy_import_sources set permission_reference=$2,permission_through=$3::date where source_id=$1 and permission_through=$4::date and import_allowed=false returning source_id,permission_through::text,import_allowed',[v.sourceId,v.permissionReference,v.permissionThrough,v.expectedThrough]);
   if(changed?.rows?.length!==1||changed.rows[0].source_id!==v.sourceId||changed.rows[0].permission_through!==v.permissionThrough||changed.rows[0].import_allowed!==false)throw Error('Unconfirmed renewal');
   const audit=await db.query('insert into private.vacancy_source_renewal_events(event_id,source_id,actor_id,prior_reference,next_reference,prior_through,next_through) values($1::uuid,$2,$3::uuid,$4,$5,$6::date,$7::date) returning event_id',[v.eventId,v.sourceId,actorId,old.permission_reference,v.permissionReference,v.expectedThrough,v.permissionThrough]);
   if(audit?.rows?.length!==1||audit.rows[0].event_id!==v.eventId)throw Error('Unconfirmed audit');
   return {sourceId:v.sourceId,eventId:v.eventId,permissionThrough:v.permissionThrough,importAllowed:false,retrievalConfigured:false,publicationEnabled:false,retryAuthorized:false,status:'recorded'};
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
