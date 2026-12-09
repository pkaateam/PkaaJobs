// Integrated server-only prototype. No HTTP route, deployment, live secrets,
// or supported revocation implementation is included. Dependencies must use
// the same pinned project and a dedicated session-mode database connection.
import {runAccountAccessOperation} from './account-access-orchestrator.mjs';
import {withAccountTargetLock,createJournalAdapter} from './account-access-journal-adapter.mjs';
import {createVerifiedTransaction} from './verified-admin-transaction.mjs';
import {createBanProvenanceAdapter} from './ban-provenance-adapter.mjs';
import {createSessionVerificationAdapter} from './session-verification-adapter.mjs';

export function createAccountAccessService({connect,verifyCredential,admin,authorizeBanOwnership,revokeSessions,now=Date.now}){
 if(typeof admin?.getUserById!=='function'||typeof admin?.updateUserById!=='function'||typeof connect!=='function'||typeof verifyCredential!=='function'||typeof authorizeBanOwnership!=='function'||(revokeSessions!==undefined&&typeof revokeSessions!=='function'))throw Error('Account access backend dependencies incomplete');
 // No supported administrator-only revoker is presumed. When omitted, the
 // session adapter requires independently observed zero sessions and otherwise
 // leaves the durable operation unconfirmed behind the closed gate.
 const runVerifiedTransaction=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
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
  // Compare exact UTC timestamps, preserving provider microseconds.
  const canonical=value=>{
   if(value==null)return null;
   if(typeof value!=='string')throw Error('Invalid ban timestamp');
   const m=value.match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?(?:Z|\+00:00)$/);
   if(!m||!Number.isFinite(Date.parse(value)))throw Error('Invalid ban timestamp');
   return m[1]+'.'+(m[2]||'').padEnd(6,'0')+'Z';
  };
  const authAdapter=createBanProvenanceAdapter({guard,now,
   readRecord:async id=>{
    if(id!==targetId)throw Error('Provenance scope mismatch');
    return tx(async db=>{
     const result=await db.query("select target_user_id,state,suspend_request_id,restore_request_id,to_char(observed_banned_until at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as observed_until from private.account_access_ban_provenance where target_user_id=$1::uuid",[id]);
     if(!Array.isArray(result?.rows)||result.rows.length>1)throw Error('Provenance inventory unconfirmed');
     if(!result.rows.length)return null;
     const r=result.rows[0];
     return {targetId:r.target_user_id,state:r.state,suspendRequestId:r.suspend_request_id,restoreRequestId:r.restore_request_id,observedUntil:canonical(r.observed_until)};
    });
   },
   readProvider:async id=>{
    if(id!==targetId)throw Error('Provider scope mismatch');
    const result=await admin.getUserById(id);
    if(result?.error||result?.data?.user?.id!==id)throw Error('Provider state unconfirmed');
    return {targetId:id,bannedUntil:canonical(result.data.user.banned_until)};
   },
   advance:async(op,step,until)=>{
    assertScope(op);
    return tx(async db=>{
     const r=await db.query('select private.advance_account_ban_provenance($1::uuid,$2::uuid,$3::text,$4::timestamptz) as advanced',[op.requestId,targetId,step,until]);
     return r?.rows?.length===1&&r.rows[0].advanced===true;
    });
   },
   writeProvider:async(id,ban)=>{
    if(id!==targetId)throw Error('Provider scope mismatch');
    const result=await admin.updateUserById(id,{ban_duration:ban?'876000h':'none'});
    return !result?.error&&result?.data?.user?.id===id;
   }
  });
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
