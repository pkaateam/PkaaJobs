// Disabled private source management. No live fetch or publication.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const sourceId=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const reference=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(v);
const origin=v=>{try{const u=new URL(v);return typeof v==='string'&&v===u.origin&&u.protocol==='https:'&&/^[a-z0-9.-]+$/.test(u.hostname)&&u.hostname.includes('.')&&!u.hostname.endsWith('.')&&!/^\d+(?:\.\d+)*$/.test(u.hostname)&&!/\.(?:localhost|local|internal|invalid|test)$/.test(u.hostname)&&!u.port;}catch{return false;}};
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function createVacancySourceStore({enabled=false,connect,verifyCredential,now=Date.now,verifyPermission}={}){
 if([connect,verifyCredential,now,verifyPermission].some(f=>typeof f!=='function'))throw Error('Trusted source dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async (credential,actorId,input)=>{
  if(enabled!==true)throw Error('Source management unavailable');
  if(!id(actorId)||!id(input?.eventId)||!sourceId(input?.sourceId)||input.confirmation!==true)throw Error('Invalid source request');
  const action=input.action;
  if(action==='register'){
   if(!exact(input,['action','sourceId','eventId','origin','permissionReference','permissionThrough','confirmation'])||!origin(input.origin)||!reference(input.permissionReference)||!day(input.permissionThrough))throw Error('Invalid registration');
  }else if(action==='enable'||action==='disable'){
   if(!exact(input,['action','sourceId','eventId','confirmation']))throw Error('Invalid permission change');
  }else throw Error('Invalid action');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Same source table lock boundary as the batch writer. No outbound I/O
    // except a trusted permission verifier using separately reviewed evidence.
    await db.query('lock table private.vacancy_import_sources in share row exclusive mode');
    const old=await db.query('select source_id,origin,permission_reference,permission_through::text,import_allowed from private.vacancy_import_sources where source_id=$1 for update',[input.sourceId]);
    if(!Array.isArray(old?.rows)||old.rows.length>1)throw Error('Unconfirmed source');
    const previous=old.rows[0];
    const asOf=new Date(now()).toISOString().slice(0,10);
    let next;
    if(action==='register'){
     if(previous||input.permissionThrough<asOf)throw Error('Source already exists or permission expired');
     next={source_id:input.sourceId,origin:input.origin,permission_reference:input.permissionReference,permission_through:input.permissionThrough,import_allowed:false};
    }else{
     if(!previous||previous.import_allowed===(action==='enable'))throw Error('Source unavailable or state unchanged');
     next={...previous,import_allowed:action==='enable'};
     if(next.import_allowed){
      if(!origin(next.origin)||!reference(next.permission_reference)||!day(next.permission_through)||next.permission_through<asOf)throw Error('Permission expired');
      // The server must verify actual external permission evidence, not merely
      // trust a reference string or a browser-supplied claim.
      const evidence=await verifyPermission({sourceId:next.source_id,origin:next.origin,permissionReference:next.permission_reference,permissionThrough:next.permission_through,asOf});
      if(evidence!==true)throw Error('Permission not verified');
     }
    }
    const changed=action==='register'?await db.query('insert into private.vacancy_import_sources(source_id,origin,permission_reference,permission_through,recorded_by) values($1,$2,$3,$4::date,$5::uuid) returning source_id,import_allowed',[next.source_id,next.origin,next.permission_reference,next.permission_through,actorId]):await db.query('update private.vacancy_import_sources set import_allowed=$2 where source_id=$1 and import_allowed=$3 returning source_id,import_allowed',[input.sourceId,next.import_allowed,previous.import_allowed]);
    if(changed?.rows?.length!==1||changed.rows[0].source_id!==input.sourceId||changed.rows[0].import_allowed!==next.import_allowed)throw Error('Source change unconfirmed');
    const audit=await db.query('insert into private.vacancy_import_source_events(event_id,source_id,actor_id,action,prior_allowed,next_allowed) values($1::uuid,$2,$3::uuid,$4,$5,$6) returning event_id',[input.eventId,input.sourceId,actorId,action,previous?.import_allowed??null,next.import_allowed]);
    if(audit?.rows?.length!==1||audit.rows[0].event_id!==input.eventId)throw Error('Audit unconfirmed');
    return {sourceId:input.sourceId,eventId:input.eventId,action,importAllowed:next.import_allowed,publicationEnabled:false,retrievalEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
