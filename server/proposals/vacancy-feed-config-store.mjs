// Inactive feed configuration transaction. No network retrieval or scheduling.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {feedURL} from './vacancy-feed-reader.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
export function createVacancyFeedConfigStore({enabled=false,connect,verifyCredential,verifyPermission,now=Date.now}={}){
 if([connect,verifyCredential,verifyPermission,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,actorId,input)=>{
  if(enabled!==true)throw Error('Feed configuration unavailable');
  if(!id(actorId)||!id(input?.eventId)||!source(input?.sourceId)||input.confirmation!==true||!['register','enable','disable'].includes(input.action))throw Error('Invalid feed change');
  const keys=input.action==='register'?'action,confirmation,eventId,feedUrl,sourceId':'action,confirmation,eventId,sourceId';
  if(Object.keys(input).sort().join(',')!==keys||input.action==='register'&&(typeof input.feedUrl!=='string'||input.feedUrl.length>2048))throw Error('Invalid input');
  const client=await connect();let committed=false;
  try{const result=await run(client,credential,actorId,async db=>{
   // Same lock order as the batch writer: source registry before feed config.
   await db.query('lock table private.vacancy_import_sources in share mode');
   await db.query('lock table private.vacancy_import_feed_configs in share row exclusive mode');
   const s=await db.query('select source_id,origin,permission_reference,permission_through::text,import_allowed from private.vacancy_import_sources where source_id=$1',[input.sourceId]);
   const sr=s?.rows?.[0];if(s?.rows?.length!==1||sr.source_id!==input.sourceId)throw Error('Source unavailable');
   const f=await db.query('select source_id,feed_url,retrieval_allowed from private.vacancy_import_feed_configs where source_id=$1 for update',[input.sourceId]);
   if(!Array.isArray(f?.rows)||f.rows.length>1)throw Error('Feed unavailable');
   const old=f.rows[0],action=input.action,asOf=new Date(now()).toISOString().slice(0,10);
   if(old&&(old.source_id!==input.sourceId||typeof old.retrieval_allowed!=='boolean'))throw Error('Invalid config');
   if(action==='register'&&old||action!=='register'&&(!old||old.retrieval_allowed===(action==='enable')))throw Error('State unavailable');
   const feedUrl=action==='register'?input.feedUrl:old.feed_url;
   // Revocation is always possible even if old URL or permission is invalid.
   if(action!=='disable'){
    const url=feedURL({origin:sr.origin,feedUrl});
    if(url.href!==feedUrl)throw Error('Canonical feed URL required');
    if(action==='enable'){
     if(sr.import_allowed!==true||!day(sr.permission_through)||sr.permission_through<asOf||typeof sr.permission_reference!=='string'||!sr.permission_reference)throw Error('Source permission unavailable');
     if(await verifyPermission({sourceId:input.sourceId,origin:sr.origin,feedUrl,permissionReference:sr.permission_reference,permissionThrough:sr.permission_through,asOf})!==true)throw Error('Independent feed permission unconfirmed');
    }
   }
   const next=action==='enable';
   const changed=action==='register'?await db.query('insert into private.vacancy_import_feed_configs(source_id,feed_url,retrieval_allowed) values($1,$2,false) returning source_id,retrieval_allowed',[input.sourceId,feedUrl]):await db.query('update private.vacancy_import_feed_configs set retrieval_allowed=$2 where source_id=$1 and retrieval_allowed=$3 returning source_id,retrieval_allowed',[input.sourceId,next,old.retrieval_allowed]);
   if(changed?.rows?.length!==1||changed.rows[0].source_id!==input.sourceId||changed.rows[0].retrieval_allowed!==next)throw Error('Feed change unconfirmed');
   const audit=await db.query('insert into private.vacancy_import_feed_events(event_id,source_id,actor_id,action,prior_allowed,next_allowed) values($1::uuid,$2,$3::uuid,$4,$5,$6) returning event_id',[input.eventId,input.sourceId,actorId,action,old?.retrieval_allowed??null,next]);
   if(audit?.rows?.length!==1||audit.rows[0].event_id!==input.eventId)throw Error('Audit unconfirmed');
   return {sourceId:input.sourceId,eventId:input.eventId,action,retrievalConfigured:next,publicationEnabled:false,fetched:false,retryAuthorized:false};
  });committed=true;return result;}finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
