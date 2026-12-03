// Disabled private review decisions. Never writes public jobs.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function allowedImportDecision(outcome,decision){
 if(decision==='reject')return ['pending-review','conflict-review','possible-duplicate-review'].includes(outcome);
 if(decision==='confirm-duplicate')return ['duplicate','conflict-review','possible-duplicate-review'].includes(outcome);
 return decision==='retain-for-draft'&&outcome==='pending-review';
}
export function createVacancyImportDecisionStore({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async (credential,actorId,input)=>{
  if(enabled!==true)throw Error('Review unavailable');
  if(!id(actorId)||!id(input?.batchId)||!id(input?.eventId)||!Number.isInteger(input.rowIndex)||input.rowIndex<0||input.rowIndex>199||!allowedImportDecision(input.expectedOutcome,input.decision)||input.confirmation!==true)throw Error('Invalid review decision');
  const {batchId,eventId,rowIndex,expectedOutcome,decision}=input;
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Follow batch writer lock ordering; hold source policy stable.
    await db.query('lock table private.vacancy_import_sources in share mode');
    const row=await db.query('select outcome,source_id,closing_date::text from private.vacancy_import_review_rows where batch_id=$1::uuid and row_index=$2 for update',[batchId,rowIndex]);
    if(row?.rows?.length!==1||row.rows[0].outcome!==expectedOutcome)throw Error('Review row changed');
    const prior=await db.query('select event_id,reviewer_id,decision from private.vacancy_import_review_events where batch_id=$1::uuid and row_index=$2',[batchId,rowIndex]);
    const receipt={batchId,rowIndex,eventId,decision,publicationEnabled:false};
    if(prior?.rows?.length===1){
     const p=prior.rows[0];
     if(p.event_id!==eventId||p.reviewer_id!==actorId||p.decision!==decision)throw Error('Review already decided');
     return {...receipt,outcome:'existing'};
    }
    if(prior?.rows?.length!==0)throw Error('Review history unconfirmed');
    if(decision==='retain-for-draft'){
     const asOf=new Date(now()).toISOString().slice(0,10);
     const source=await db.query('select import_allowed,permission_through::text from private.vacancy_import_sources where source_id=$1',[row.rows[0].source_id]);
     if(source?.rows?.length!==1||source.rows[0].import_allowed!==true||typeof source.rows[0].permission_through!=='string'||source.rows[0].permission_through<asOf||typeof row.rows[0].closing_date!=='string'||row.rows[0].closing_date<asOf)throw Error('Source permission or vacancy expired');
    }
    const saved=await db.query('insert into private.vacancy_import_review_events(event_id,batch_id,row_index,reviewer_id,decision) values($1::uuid,$2::uuid,$3,$4::uuid,$5) returning event_id,reviewer_id,decision',[eventId,batchId,rowIndex,actorId,decision]);
    if(saved?.rows?.length!==1||saved.rows[0].event_id!==eventId||saved.rows[0].reviewer_id!==actorId||saved.rows[0].decision!==decision)throw Error('Review event unconfirmed');
    return {...receipt,outcome:'created'};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
