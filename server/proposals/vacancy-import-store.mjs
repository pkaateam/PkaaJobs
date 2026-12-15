// Disabled review-only persistence proposal. No source retrieval or publication.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
import {planVacancyImport,vacancyDigest} from './vacancy-import-plan.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const rowsOf=(r,max)=>{if(!Array.isArray(r?.rows)||r.rows.length>max)throw Error('Incomplete import context');return r.rows;};
export function createVacancyImportStore({enabled=false,connect,verifyCredential,authorizeFeedBatch=null,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function')||authorizeFeedBatch!==null&&typeof authorizeFeedBatch!=='function')throw Error('Trusted import dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async (credential,actorId,input)=>{
  if(enabled!==true)throw Error('Import unavailable');
  if(!id(actorId)||!id(input?.batchId)||!Array.isArray(input.rows)||input.rows.length<1||input.rows.length>200)throw Error('Invalid batch');
  const {batchId,rows,feedEvidence}=input;
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    // Serializes all proposal batch writers. Source permission changes wait
    // until the batch commits. All future writers must use this order.
    await db.query('lock table private.vacancy_import_batches in share row exclusive mode');
    await db.query('lock table private.vacancy_import_sources in share mode');
    const asOf=new Date(now()).toISOString().slice(0,10);
    if(feedEvidence!==undefined){
     if(!feedEvidence||typeof feedEvidence.sourceId!=='string'||rows.some(r=>r!==null&&r?.sourceId!==feedEvidence.sourceId))throw Error('Feed scope mismatch');
     await db.query('lock table private.vacancy_import_feed_configs in share mode');
     const match=await db.query('select s.origin,s.permission_reference,s.permission_through::text,s.import_allowed,f.feed_url,f.retrieval_allowed from private.vacancy_import_sources s join private.vacancy_import_feed_configs f using(source_id) where s.source_id=$1',[feedEvidence.sourceId]);
     const r=match?.rows?.[0];
     if(match?.rows?.length!==1||r.import_allowed!==true||r.retrieval_allowed!==true||r.origin!==feedEvidence.origin||r.feed_url!==feedEvidence.feedUrl||r.permission_reference!==feedEvidence.permissionReference||r.permission_through!==feedEvidence.permissionThrough||r.permission_through<asOf)throw Error('Feed authorization changed');
    }
    if(authorizeFeedBatch!==null){if(!feedEvidence)throw Error('Scheduled feed evidence required');if(await authorizeFeedBatch(db,actorId,input)!==true)throw Error('Scheduled batch denied');}
    const sourceRows=rowsOf(await db.query('select source_id,origin,permission_through::text,import_allowed from private.vacancy_import_sources order by source_id limit 1001'),1000);
    const sources=new Map(sourceRows.map(r=>[r.source_id,{origins:[r.origin],permissionThrough:r.permission_through,importAllowed:r.import_allowed}]));
    const history=rowsOf(await db.query("select source_id,external_id,source_url_digest,title,company,location,closing_date::text from private.vacancy_import_review_rows where outcome not in ('rejected','duplicate') order by batch_id,row_index limit 10001"),10000);
    const existing=history.map(r=>({sourceId:r.source_id,externalId:r.external_id,sourceUrlDigest:r.source_url_digest,title:r.title,company:r.company,location:r.location,closingDate:r.closing_date}));
    const plan=planVacancyImport({rows,sources,existing,asOf});
    // Repeated batch IDs fail closed rather than overwriting or claiming
    // idempotent success. Client reconciliation remains a separate contract.
    const batch=await db.query('insert into private.vacancy_import_batches(batch_id,actor_id,review_date,expected_rows,feed_source_id) values($1::uuid,$2::uuid,$3::date,$4,$5) returning batch_id',[batchId,actorId,asOf,rows.length,feedEvidence?.sourceId??null]);
    if(batch?.rows?.length!==1||batch.rows[0].batch_id!==batchId)throw Error('Batch unconfirmed');
    for(const item of plan){
     const r=item.record;
     const urlDigest=r?vacancyDigest(r.sourceUrl):null;
     const digest=r?vacancyDigest(JSON.stringify([r.title,r.company,r.location,r.closingDate,urlDigest])):null;
     const saved=await db.query('insert into private.vacancy_import_review_rows(batch_id,row_index,source_id,external_id,source_url_digest,content_digest,title,company,location,closing_date,outcome,reason) values($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10::date,$11,$12) returning row_index',[batchId,item.index,r?.sourceId??null,r?.externalId??null,urlDigest,digest,r?.title??null,r?.company??null,r?.location??null,r?.closingDate??null,item.status,item.reason]);
     if(saved?.rows?.length!==1||saved.rows[0].row_index!==item.index)throw Error('Row unconfirmed');
    }
    return {batchId,results:plan.map(({index,status,reason})=>({index,status,reason})),persisted:true,publicationEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
