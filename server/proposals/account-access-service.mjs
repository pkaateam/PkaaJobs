// Integrated server-only prototype. No HTTP route, deployment, live secrets,
// or supported revocation implementation is included. Dependencies must use
// the same pinned project and a dedicated session-mode database connection.
import {runAccountAccessOperation} from './account-access-orchestrator.mjs';
import {withAccountTargetLock,createJournalAdapter} from './account-access-journal-adapter.mjs';
import {createVerifiedTransaction} from './verified-admin-transaction.mjs';
import {createAuthBanAdapter} from './supabase-auth-ban-adapter.mjs';
import {createSessionVerificationAdapter} from './session-verification-adapter.mjs';

export function createAccountAccessService({connect,verifyCredential,admin,authorizeBanOwnership,revokeSessions,now=Date.now}){
 if(typeof connect!=='function'||typeof verifyCredential!=='function'||typeof authorizeBanOwnership!=='function'||typeof revokeSessions!=='function')throw Error('Account access backend dependencies incomplete');
 const runVerifiedTransaction=createVerifiedTransaction({verifyCredential,now});
 return async function execute(credential,input){
  // All request-specific state stays inside this invocation, not a shared
  // singleton. No browser-provided actor, SQL, lock or provider configuration.
  let actorId=null,targetId=null,client=null,journal=null;
  const tx=fn=>{
   if(!client||!actorId)throw Error('Account operation lock unavailable');
   return runVerifiedTransaction(client,credential,actorId,fn);
  };
  const assertScope=op=>{
   if(!client||op?.actorId!==actorId||op?.targetId!==targetId)throw Error('Operation scope mismatch');
  };
  const guard=async(op,action)=>{
   assertScope(op);
   await tx(async db=>{
    await db.query('select private.assert_account_operation_target($1::uuid)',[targetId]);
    const result=await db.query('select exists(select 1 from private.account_access_operations o join private.account_access_state s on s.user_id=o.target_user_id where o.request_id=$1::uuid and o.actor_id=$2::uuid and o.target_user_id=$3::uuid and o.action=$4::text and o.phase=$5::text and o.expected_revision=$6::bigint and o.reason=$7::text and s.suspended and s.revision=o.expected_revision+case when o.action=\'suspend\' then 1 else 0 end) as allowed',[op.requestId,actorId,targetId,op.action,op.phase,op.expectedRevision,op.reason]);
    if(result?.rows?.length!==1||result.rows[0].allowed!==true)throw Error('Operation guard denied');
   });
   // Independent/pre-existing bans are not owned by this service by default.
   // A trusted durable provenance implementation is mandatory for ban changes.
   if(['ban','unban','verify_ban','verify_unban'].includes(action)&&await authorizeBanOwnership(op,action)!==true)throw Error('Ban ownership unconfirmed');
   return true;
  };
  const authAdapter=createAuthBanAdapter({admin,guard,now});
  const sessions=createSessionVerificationAdapter({guard,revoke:revokeSessions,observe:async id=>{
   if(id!==targetId)throw Error('Session scope mismatch');
   return tx(async db=>{
    const r=await db.query('select count(*)::text as remaining from auth.sessions where user_id=$1::uuid',[id]);
    const raw=r?.rows?.length===1?r.rows[0].remaining:null;
    if(typeof raw!=='string'||!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw)))throw Error('Session inventory unconfirmed');
    return {targetId:id,remainingSessions:Number(raw)};
   });
  }});
  const adapter={
   authorizeAdministrator:async token=>{
    if(token!==credential)throw Error('Credential mismatch');
    const claims=await verifyCredential(token);
    actorId=claims?.sub;
    return actorId;
   },
   withTargetLock:async(id,work)=>withAccountTargetLock(connect,id,async db=>{
    client=db;targetId=id;
    try{
     journal=createJournalAdapter({client,runVerifiedTransaction,credential,actorId,targetId});
     return await work();
    }finally{client=null;journal=null;targetId=null;}
   }),
   assertActiveAdministrator:async(token,id)=>{
    if(token!==credential||id!==actorId)throw Error('Administrator scope mismatch');
    await tx(async()=>true);
   },
   beginOrResume:(...args)=>journal.beginOrResume(...args),
   assertOrdinaryTarget:op=>journal.assertOrdinaryTarget(op),
   assertGateClosed:op=>guard(op,'verify_gate'),
   closeGateAndAdvance:(...args)=>journal.closeGateAndAdvance(...args),
   openGateAndComplete:(...args)=>journal.openGateAndComplete(...args),
   advancePhase:(...args)=>journal.advancePhase(...args),
   ...authAdapter,...sessions
  };
  return runAccountAccessOperation(adapter,credential,input);
 };
}
