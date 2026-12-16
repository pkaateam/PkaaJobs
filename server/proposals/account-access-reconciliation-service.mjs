// Read-only server proposal; not a deployed route. The status describes a
// snapshot, never permission to retry or automatically repair an Auth write.
import {createVerifiedTransaction} from './verified-admin-transaction.mjs';
import {withAccountTargetLock} from './account-access-journal-adapter.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&uuid.test(v);
const states=new Set(['account_missing','historical_complete','gate_missing','ban_reconciliation_required','release_reconciliation_required','provider_state_mismatch','sessions_remaining','review_required']);
const phases={suspend:['begin','gate_closed','auth_banned','sessions_revoked','complete'],restore:['begin','sessions_revoked','auth_unbanned','complete']};
const provenance=new Set(['pending','confirmed','release_pending','released',null]);
export function sanitizeReconciliationSnapshot(requestId,r){
 if(r?.status==='not_found')return {status:'not_found'};
 if(!r||r.requestId!==requestId||!Object.hasOwn(phases,r.action)||!phases[r.action].includes(r.phase)||!states.has(r.status)||!(r.gateClosed===null||typeof r.gateClosed==='boolean')||!(r.revision===null||Number.isSafeInteger(r.revision)&&r.revision>=0)||!provenance.has(r.provenanceState)||typeof r.providerBanActive!=='boolean'||!Number.isSafeInteger(r.remainingSessions)||r.remainingSessions<0||typeof r.observedAt!=='string'||!Number.isFinite(Date.parse(r.observedAt)))throw Error('Reconciliation snapshot unconfirmed');
 return {requestId,action:r.action,phase:r.phase,status:r.status,gateClosed:r.gateClosed,revision:r.revision,provenanceState:r.provenanceState,providerBanActive:r.providerBanActive,remainingSessions:r.remainingSessions,observedAt:r.observedAt};
}
export function createReconciliationService({connect,verifyCredential,now=Date.now}={}){
 if(typeof connect!=='function'||typeof verifyCredential!=='function')throw Error('Trusted reconciliation dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async(credential,requestId)=>{
  if(!validId(requestId))throw Error('Invalid request identifier');
  requestId=requestId.toLowerCase();
  const claims=await verifyCredential(credential),actor=claims?.sub;
  if(!validId(actor))throw Error('Administrator identity unconfirmed');
  return withAccountTargetLock(connect,actor,client=>transaction(client,credential,actor,async db=>{
   const result=await db.query('select private.account_access_reconciliation_status($1::uuid) as snapshot',[requestId]);
   if(result?.rows?.length!==1)throw Error('Reconciliation snapshot unavailable');
   return sanitizeReconciliationSnapshot(requestId,result.rows[0].snapshot);
  }));
 };
}
