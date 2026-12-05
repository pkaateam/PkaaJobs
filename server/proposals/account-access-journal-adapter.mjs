// Server-only database journal adapter proposal. Not a deployed endpoint.
// The caller MUST provide a dedicated direct/session-mode PostgreSQL client,
// not a transaction-mode pooler, and a trusted transaction implementation
// that verifies administrator identity/session using server-side credentials.
// No privileged database connection string or client-side access is provided.
import {isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const phases={suspend:['begin','gate_closed','auth_banned','sessions_revoked','complete'],restore:['begin','sessions_revoked','auth_unbanned','complete']};
const id=v=>typeof v==='string'&&uuid.test(v);
function journal(result){
 const r=result?.rows;
 if(!Array.isArray(r)||r.length!==1)throw Error('Journal result unconfirmed');
 const x=r[0],revision=typeof x.expected_revision==='string'&&/^\d+$/.test(x.expected_revision)?Number(x.expected_revision):x.expected_revision;
 if(!id(x.request_id)||!id(x.target_user_id)||!id(x.actor_id)||!Object.hasOwn(phases,x.action)||!phases[x.action].includes(x.phase)||!Number.isSafeInteger(revision)||revision<0||typeof x.reason!=='string')throw Error('Invalid journal record');
 return {requestId:x.request_id,targetId:x.target_user_id,actorId:x.actor_id,action:x.action,expectedRevision:revision,reason:x.reason,phase:x.phase};
}
const columns='request_id,target_user_id,actor_id,action,expected_revision,reason,phase';
// PostgreSQL session-level advisory lock survives short transactions and
// serializes this adapter across server processes. Every target mutation
// MUST use the same lock namespace, including any future role change service.
// Dedicated connections must be destroyed if unlock cannot be confirmed.
export async function withAccountTargetLock(connect,targetId,work){
 if(typeof connect!=='function'||!id(targetId)||typeof work!=='function')throw Error('Invalid account lock request');
 const client=await connect();
 let locked=false,healthy=false;
 const key='pkaajobs:account-access:'+targetId.toLowerCase();
 try{
  if(isTransactionConnectionPoisoned(client))throw Error('Database connection unusable');
  const result=await client.query('select pg_try_advisory_lock(hashtextextended($1,0)) as acquired',[key]);
  if(result?.rows?.length!==1||typeof result.rows[0].acquired!=='boolean')throw Error('Lock state unconfirmed');
  if(!result.rows[0].acquired){healthy=true;throw Error('Account operation busy');}
  locked=true;
  return await work(client);
 }finally{
  try{
   if(locked&&!isTransactionConnectionPoisoned(client)){
    const result=await client.query('select pg_advisory_unlock(hashtextextended($1,0)) as released',[key]);
    if(result?.rows?.length!==1||result.rows[0].released!==true)throw Error('Account lock release unconfirmed');
    healthy=true;
   }
  }finally{
   // Adapter contract: release(true) DESTROYS the physical connection.
   await client.release(!healthy||isTransactionConnectionPoisoned(client));
  }
 }
}
// runVerifiedTransaction must execute on the SAME locked client, establish
// independently verified JWT identity in a short transaction, and roll back
// on failure. Never accept arbitrary claims or SQL from the browser.
export function createJournalAdapter({client,runVerifiedTransaction,credential,actorId,targetId}){
 if(!client||typeof runVerifiedTransaction!=='function'||!id(actorId)||!id(targetId)||actorId.toLowerCase()===targetId.toLowerCase())throw Error('Invalid trusted journal adapter');
 const tx=fn=>runVerifiedTransaction(client,credential,actorId,fn);
 const check=op=>{if(!op||op.actorId!==actorId||op.targetId!==targetId||!id(op.requestId)||!Object.hasOwn(phases,op.action)||!phases[op.action].includes(op.phase))throw Error('Journal scope mismatch');};
 const validate=(result,expected,phase)=>{
  const op=journal(result);
  check(op);
  if(['requestId','targetId','actorId','action','expectedRevision','reason'].some(k=>op[k]!==expected[k])||(phase&&op.phase!==phase))throw Error('Journal response mismatch');
  return op;
 };
 const advance=async(op,next)=>{
  check(op);
  if(phases[op.action][phases[op.action].indexOf(op.phase)+1]!==next)throw Error('Invalid journal transition');
  return tx(async db=>validate(await db.query('select '+columns+' from private.advance_account_access_operation($1::uuid,$2::text,$3::text)',[op.requestId,op.phase,next]),op,next));
 };
 return Object.freeze({
  beginOrResume:async(request,actor)=>{
   const expected={...request,actorId:actor};
   if(actor!==actorId||request?.targetId!==targetId||!id(request.requestId)||!Object.hasOwn(phases,request.action)||!Number.isSafeInteger(request.expectedRevision)||request.expectedRevision<0||typeof request.reason!=='string'||request.reason.trim()!==request.reason||!request.reason||request.reason.length>2000)throw Error('Invalid journal request');
   return tx(async db=>validate(await db.query('select '+columns+' from private.begin_account_access_operation($1::uuid,$2::uuid,$3::text,$4::bigint,$5::text)',[request.requestId,targetId,request.action,request.expectedRevision,request.reason]),expected));
  },
  assertOrdinaryTarget:async op=>{check(op);await tx(db=>db.query('select private.assert_account_operation_target($1::uuid)',[targetId]));},
  advancePhase:advance,
  closeGateAndAdvance:async(op,next)=>{if(op?.action!=='suspend'||op.phase!=='begin'||next!=='gate_closed')throw Error('Invalid close transition');return advance(op,next);},
  openGateAndComplete:async(op,next)=>{if(op?.action!=='restore'||op.phase!=='auth_unbanned'||next!=='complete')throw Error('Invalid restore transition');return advance(op,next);}
 });
}
