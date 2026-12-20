import {validateDisputeIntake} from './recruitment-dispute-contract.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const context="select (transaction_timestamp() = statement_timestamp()) as fresh_statement,current_user::text as role, session_user::text as login, nullif(current_setting('request.jwt.claims',true),'') as claims, nullif(current_setting('request.jwt.claim.sub',true),'') as sub, nullif(current_setting('request.jwt.claim.role',true),'') as claim_role";
const lock='select private.communication_lock_participant_session($1::uuid,$2::text) as allowed';
export function createDisputeStore({enabled=false,checkout,verifySession,loginName}={}){
 return async input=>{
  if(enabled!==true||typeof checkout!=='function'||typeof verifySession!=='function'||typeof loginName!=='string'||!/^pkaa_dispute_[a-z0-9_]+$/.test(loginName))throw Error('Dispute unavailable');
  const {credential,ownerId,sessionId,role,applicationId,category,reason}=input;
  const data=validateDisputeIntake({applicationId,category,reason});
  const valid=s=>s?.verified===true&&s.anonymous===false&&s.ownerId===ownerId&&s.sessionId===sessionId&&s.role===role;
  if(!uuid(ownerId)||!uuid(sessionId)||!['candidate','employer'].includes(role)||typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential)||!valid(await verifySession(credential)))throw Error('Dispute denied');
  const client=await checkout();
  let begun=false,committing=false,discard=true;
  const clean=async()=>{const q=await client.query(context);const x=q?.rows?.[0];return q?.rows?.length===1&&x.fresh_statement===true&&x.role==='pkaa_dispute_intake'&&x.login===loginName&&x.claims===null&&x.sub===null&&x.claim_role===null;};
  const command=async(s,expected)=>{if((await client.query(s))?.command!==expected)throw Error('Transaction unconfirmed');};
  try{
   if(!await clean())throw Error('Unsafe checkout');
   await command('begin','BEGIN');begun=true;
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false}),ownerId,'authenticated']);
   const verifyLock=async()=>{if(!valid(await verifySession(credential)))throw Error('Session changed');const q=await client.query(lock,[sessionId,role]);if(q?.rows?.length!==1||q.rows[0].allowed!==true)throw Error('Session denied');};
   await verifyLock();
   const q=await client.query('select private.record_recruitment_dispute($1::uuid,$2::text,$3::uuid,$4::text,$5::text) as result',[sessionId,role,data.applicationId,data.category,data.reason]);
   const x=q?.rows?.[0]?.result;
   let result;
   if(q?.rows?.length!==1)throw Error('Invalid result');
   if(['conflict','rate_limited','denied'].includes(x?.status))result={status:x.status};
   else if(x?.status==='recorded'&&x.ownerId===ownerId&&x.applicationId===applicationId&&uuid(x.disputeId))result={status:'recorded',ownerId,applicationId,disputeId:x.disputeId};
   else throw Error('Invalid result');
   await verifyLock();
   committing=true;await command('commit','COMMIT');begun=false;
   // A confirmed commit is never retried or rolled back. Dispose if cleanup cannot be proven.
   try{discard=!await clean();}catch{discard=true;}
   return result;
  }catch{
   if(begun&&!committing){try{await command('rollback','ROLLBACK');begun=false;discard=!await clean();}catch{discard=true;}}
   throw Error('Dispute outcome unconfirmed');
  }finally{try{await client.release(discard);}catch{/* No retry or rollback after confirmed commit. Pool must guarantee disposal. */}}
 };
}
