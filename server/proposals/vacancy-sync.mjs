// Inactive manual synchronization composition. No scheduler or publication.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {createVacancySyncJournal,withVacancySyncJournal} from './vacancy-sync-journal.mjs';
import {createVacancyFeedReader} from './vacancy-feed-reader.mjs';
import {createVacancyImportStore} from './vacancy-import-store.mjs';
import {createVacancyDailyReservation} from './vacancy-daily-reservation.mjs';
import {createScheduledRetrievalVerifier,verifyScheduledReservationInTransaction} from './vacancy-scheduled-authorization.mjs';
import {createScheduledVacancyExecution} from './vacancy-scheduled-execution.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
export function createVacancySync({enabled=false,readFeed,saveBatch,authorizeEmpty=null}={}){
 if([readFeed,saveBatch].some(f=>typeof f!=='function')||authorizeEmpty!==null&&typeof authorizeEmpty!=='function')throw Error('Trusted synchronization dependencies required');
 return async (credential,actorId,input)=>{
  if(enabled!==true)throw Error('Synchronization unavailable');
  if(!id(actorId)||!id(input?.batchId)||!source(input?.sourceId)||input.confirmation!==true||Object.keys(input).sort().join(',')!=='batchId,confirmation,sourceId')throw Error('Invalid synchronization request');
  const {batchId,sourceId}=input;
  const feed=await readFeed(credential,actorId,sourceId);
  if(feed?.sourceId!==sourceId||feed.evidence?.sourceId!==sourceId||feed.persisted!==false||feed.publicationEnabled!==false||!Array.isArray(feed.rows)||feed.rows.length>200||feed.rows.some(r=>r!==null&&r?.sourceId!==sourceId))throw Error('Unconfirmed feed');
  if(feed.rows.length===0){
   if(authorizeEmpty!==null&&await authorizeEmpty(credential,actorId,{batchId,sourceId,feedEvidence:feed.evidence})!==true)throw Error('Empty feed authorization unconfirmed');
   return {batchId,sourceId,status:'empty',persisted:false,publicationEnabled:false,counts:{}};
  }
  // Never accept precomputed feed-local decisions as historical dedupe results.
  const saved=await saveBatch(credential,actorId,{batchId,rows:feed.rows,feedEvidence:feed.evidence});
  if(saved?.batchId!==batchId||saved.persisted!==true||saved.publicationEnabled!==false||!Array.isArray(saved.results)||saved.results.length!==feed.rows.length||saved.results.some((r,i)=>r?.index!==i||!outcomes.includes(r.status)))throw Error('Unconfirmed synchronization');
  const counts=Object.fromEntries(outcomes.map(k=>[k,0]));for(const r of saved.results)counts[r.status]++;
  return {batchId,sourceId,status:'recorded',persisted:true,publicationEnabled:false,counts};
 };
}
function createIntegratedSyncCore({enabled=false,connect,verifyCredential,verifyPermission,now=Date.now,resolveHost,transport,beforeTransport,authorizeFeedBatch,authorizeEmpty}={}){
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 const readFeed=async (credential,actorId,sourceId)=>{
  const loadAuthorizedSource=async requested=>{
   if(requested!==sourceId)throw Error('Source scope mismatch');
   const client=await connect();let committed=false;
   try{
    const result=await run(client,credential,actorId,async db=>{
     const match=await db.query('select s.source_id,s.origin,s.permission_reference,s.permission_through::text,s.import_allowed,f.feed_url,f.retrieval_allowed from private.vacancy_import_sources s join private.vacancy_import_feed_configs f using(source_id) where s.source_id=$1',[requested]);
     const r=match?.rows?.[0];if(match?.rows?.length!==1||r.source_id!==requested)throw Error('Source unavailable');
     return {sourceId:r.source_id,origin:r.origin,permissionReference:r.permission_reference,permissionThrough:r.permission_through,importAllowed:r.import_allowed,feedUrl:r.feed_url,retrievalAllowed:r.retrieval_allowed};
    });committed=true;return result;
   }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
  };
  return createVacancyFeedReader({enabled,loadAuthorizedSource,verifyPermission,now,resolveHost,transport,beforeTransport})(sourceId);
 };
 const saveBatch=createVacancyImportStore({enabled,connect,verifyCredential,now,authorizeFeedBatch});
 return createVacancySync({enabled,readFeed,saveBatch,authorizeEmpty});
}

export function createIntegratedVacancySync({enabled=false,connect,verifyCredential,verifyPermission,now=Date.now,resolveHost,transport}={}){
 return withVacancySyncJournal({enabled,journal:createVacancySyncJournal({enabled,connect,verifyCredential,now}),synchronize:createIntegratedSyncCore({enabled,connect,verifyCredential,verifyPermission,now,resolveHost,transport})});
}
// Internal composition only. No worker, route, timer or public activation.
// Only a fresh atomic reservation in this invocation reaches the core.
export function createIntegratedScheduledVacancySync({enabled=false,schedulerActorId=null,connect,verifyCredential,verifyPermission,now=Date.now,resolveHost,transport}={}){
 const deps={enabled,schedulerActorId,connect,verifyCredential,verifyPermission,now};
 const reserve=createVacancyDailyReservation(deps),verifyBeforeRetrieval=createScheduledRetrievalVerifier(deps);
 // Keep exact feed evidence local to one invocation, never shared between workers.
 return async(credential,actorId,input)=>{
 let emptyEvidence=null;
 const finalize=createVacancySyncJournal({...deps,authorizeEmpty:async(db,owner,manual)=>{
  if(!emptyEvidence||owner!==actorId||manual.batchId!==emptyEvidence.ref.batchId||manual.sourceId!==emptyEvidence.ref.sourceId)throw Error('Scheduled empty journal scope mismatch');
  const boundary=await verifyScheduledReservationInTransaction(db,owner,emptyEvidence.ref,{expectedSource:emptyEvidence.evidence,verifyPermission,now,writeAttempt:true});
  if(now()<boundary.start||now()>=boundary.end)throw Error('Scheduled empty journal window closed');
  return true;
 }});
 return createScheduledVacancyExecution({enabled,schedulerActorId,reserve,verifyBeforeRetrieval,finalize,now,
  synchronize:async(credential,actorId,input,ref)=>{
   let transportChecked=false;
   const beforeTransport=async evidence=>{
    if(transportChecked)throw Error('Repeated transport authorization');
    transportChecked=true;
    return verifyBeforeRetrieval(credential,actorId,ref,evidence);
   };
   const authorizeFeedBatch=async(db,owner,batch)=>{
    if(!transportChecked||owner!==actorId||batch.batchId!==ref.batchId||batch.feedEvidence?.sourceId!==ref.sourceId)throw Error('Scheduled batch scope mismatch');
    const boundary=await verifyScheduledReservationInTransaction(db,owner,ref,{expectedSource:batch.feedEvidence,verifyPermission,now});
    if(now()>=boundary.end)throw Error('Scheduled batch window closed');
    return true;
   };
   // Empty feeds bypass the batch writer. Capture evidence for the journal's
   // atomic authorization and terminal update, without exposing it in results.
   const authorizeEmpty=async(token,owner,batch)=>{
    if(!transportChecked||token!==credential||owner!==actorId||batch.batchId!==ref.batchId||batch.sourceId!==ref.sourceId)throw Error('Scheduled empty feed scope mismatch');
    if(emptyEvidence!==null||!batch.feedEvidence||batch.feedEvidence.sourceId!==ref.sourceId)throw Error('Unconfirmed empty feed evidence');
    emptyEvidence={ref:{...ref},evidence:{...batch.feedEvidence}};
    return true;
   };
   return createIntegratedSyncCore({...deps,resolveHost,transport,beforeTransport,authorizeFeedBatch,authorizeEmpty})(credential,actorId,input);
  }
 })(credential,actorId,input);
 };
}
