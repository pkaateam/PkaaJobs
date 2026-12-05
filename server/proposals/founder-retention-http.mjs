// Inactive founder-only retention report. No approval, cleanup or deletion route.
import {assessRetentionGovernance} from './privacy-retention-governance.mjs';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const keys=['pendingRequests','underReviewRequests','closedRequests','reviewEvents','previousIntakeBuckets','previousReadBuckets'];
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
export function createFounderRetentionHandler({enabled=false,origin,founderId,connect,verifyCredential,loadManifest,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!uuid(founderId)||[connect,verifyCredential,loadManifest,now].some(f=>typeof f!=='function'))throw Error('Trusted founder retention configuration required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname!=='/privacy-founder/retention-report')return reply(404,{status:'not_found'});
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||request.body!==null)return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  try{const c=await verifyCredential(credential);if(c?.sub!==founderId||c.role!=='authenticated'||c.is_anonymous!==false||!uuid(c.session_id)||!Number.isSafeInteger(c.exp)||c.exp<=now()/1000)return reply(403,{status:'denied'});}catch{return reply(403,{status:'denied'});}
  let db,committed=false;
  try{
   db=await connect();
   const report=await run(db,credential,founderId,async tx=>{
    // Reuse the existing private administrator admission counter. No mutation of privacy records.
    const admission=await tx.query('select private.consume_account_access_rate_limit() as allowed');
    if(admission?.rows?.length!==1||typeof admission.rows[0].allowed!=='boolean')throw Error('Admission unconfirmed');
    if(!admission.rows[0].allowed)return null;
    const assessment=assessRetentionGovernance(await loadManifest());
    const r=await tx.query('select private.privacy_retention_inventory() as inventory');
    const i=r?.rows?.[0]?.inventory;
    if(r?.rows?.length!==1||i?.scope!=='privacy-review-metadata-only'||i.retentionApproved!==false||i.deletionEnabled!==false||!keys.every(k=>Number.isSafeInteger(i[k])&&i[k]>=0))throw Error('Inventory unconfirmed');
    return {assessment,inventory:{scope:'privacy-review-metadata-only',retentionApproved:false,deletionEnabled:false,...Object.fromEntries(keys.map(k=>[k,i[k]]))}};
   });
   committed=true;
   return report===null?reply(429,{status:'rate_limited'}):reply(200,{status:'ok',report});
  }catch{return reply(503,{status:'unavailable'});}
  finally{
   if(db){
    // Do not expose a report or an uncaught pool error when connection
    // release is unconfirmed. Never retry the transaction or release.
    try{await db.release(!committed||isTransactionConnectionPoisoned(db));}
    catch{return reply(503,{status:'unavailable'});}
   }
  }
 };
}
