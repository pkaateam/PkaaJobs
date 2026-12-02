// Server-only account access orchestration prototype.
// No network adapter, privileged key, public endpoint or deployment is provided.
// Adapter MUST implement a durable per-target lock and journal with CAS,
// reject protected/nonordinary targets, and verify administrator identity
// against Auth and database state. Never use this module from a browser.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const phases={
  suspend:['begin','gate_closed','auth_banned','sessions_revoked','complete'],
  restore:['begin','sessions_revoked','auth_unbanned','complete']
};
const validId=value=>typeof value==='string'&&uuid.test(value);
function normalize(input){
  if(!input||!validId(input.requestId)||!validId(input.targetId)||
     !Object.hasOwn(phases,input.action)||!Number.isSafeInteger(input.expectedRevision)||
     input.expectedRevision<0||typeof input.reason!=='string'||
     !input.reason.trim()||input.reason.trim().length>2000)throw Error('Invalid account access request');
  return {requestId:input.requestId.toLowerCase(),targetId:input.targetId.toLowerCase(),
    action:input.action,expectedRevision:input.expectedRevision,reason:input.reason.trim()};
}
function sameOperation(op,request,actor){
  return op&&op.actorId===actor&&['requestId','targetId','action','expectedRevision','reason']
    .every(key=>op[key]===request[key])&&phases[request.action].includes(op.phase);
}
// The trusted adapter derives actorId from a verified caller credential,
// never from input. All mutations take the persisted operation, not raw input.
// Lock and journal are durable across process crashes. No in-memory lock
// can meet that contract in a distributed/serverless deployment.
export async function runAccountAccessOperation(adapter,credential,input){
  const request=normalize(input);
  const actor=await adapter.authorizeAdministrator(credential);
  if(!validId(actor)||actor.toLowerCase()===request.targetId)throw Error('Protected target');
  const actorId=actor.toLowerCase();
  return adapter.withTargetLock(request.targetId,async()=>{
    await adapter.assertActiveAdministrator(credential,actorId);
    // Must atomically validate target role, revision, request ID and any
    // competing unfinished operation; exact retries return existing journal.
    let op=await adapter.beginOrResume(request,actorId);
    if(!sameOperation(op,request,actorId))throw Error('Invalid operation journal');
    const advance=async(next,method)=>{
      const result=await adapter[method](op,next);
      if(!sameOperation(result,request,actorId)||result.phase!==next)
        throw Error('Unconfirmed operation phase');
      op=result;
    };
    try{
      while(op.phase!=='complete'){
        await adapter.assertActiveAdministrator(credential,actorId);
        await adapter.assertOrdinaryTarget(op);
        if(request.action==='suspend'){
          if(op.phase==='begin'){
            // Atomically close application gate AND persist phase.
            await advance('gate_closed','closeGateAndAdvance');
          }else{
            await adapter.assertGateClosed(op);
            if(op.phase==='gate_closed'){
              // Ensure Auth ban via trusted server, confirm provider state.
              await adapter.ensureAuthBanned(op);
              await advance('auth_banned','advancePhase');
            }else if(op.phase==='auth_banned'){
              // Must use supported revocation; target UUID alone is not a JWT.
              await adapter.revokeAndVerifySessions(op);
              await advance('sessions_revoked','advancePhase');
            }else if(op.phase==='sessions_revoked'){
              await adapter.assertAuthBanned(op);
              await adapter.assertSessionsRevoked(op);
              await advance('complete','advancePhase');
            }
          }
        }else{
          await adapter.assertGateClosed(op);
          if(op.phase==='begin'){
            await adapter.revokeAndVerifySessions(op);
            await advance('sessions_revoked','advancePhase');
          }else if(op.phase==='sessions_revoked'){
            await adapter.ensureAuthUnbanned(op);
            await advance('auth_unbanned','advancePhase');
          }else if(op.phase==='auth_unbanned'){
            await adapter.assertAuthUnbanned(op);
            await adapter.assertSessionsRevoked(op);
            // Atomically set fresh session cutoff, open gate, write audit
            // and finish journal. Never reopen gate on a failed operation.
            await advance('complete','openGateAndComplete');
          }
        }
      }
      return {requestId:request.requestId,status:'complete'};
    }catch{
      // Do not reveal provider details, tokens or reasons; retry same ID.
      // A timed-out final commit may already have succeeded; journal is truth.
      return {requestId:request.requestId,status:'unconfirmed'};
    }
  });
}
