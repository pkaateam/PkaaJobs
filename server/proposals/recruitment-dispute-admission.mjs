// Review-only independent admission transaction. No production pool supplied.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const context="select (transaction_timestamp() = statement_timestamp()) as fresh_statement,current_user::text as role, session_user::text as login, nullif(current_setting('request.jwt.claims',true),'') as claims, nullif(current_setting('request.jwt.claim.sub',true),'') as sub, nullif(current_setting('request.jwt.claim.role',true),'') as claim_role, current_setting('statement_timeout') as statement_timeout, current_setting('lock_timeout') as lock_timeout, current_setting('idle_in_transaction_session_timeout') as idle_timeout";
export function createDisputeAdmission({enabled=false,checkout,verifySession,loginName,strictOutcomes=false}={}){
 const unavailable=()=>{if(strictOutcomes===true)throw Error('Admission unavailable');return false;};
 return async input=>{
  if(enabled!==true||typeof checkout!=='function'||typeof verifySession!=='function'||typeof loginName!=='string'||!/^pkaa_dispute_[a-z0-9_]+$/.test(loginName))return unavailable();
  const {credential,ownerId,sessionId,role,operation}=input??{};
  if(operation!=='dispute-intake'||!uuid(ownerId)||!uuid(sessionId)||!['candidate','employer'].includes(role)||typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))return false;
  const valid=async()=>{const s=await verifySession(credential);return s?.verified===true&&s.anonymous===false&&s.ownerId===ownerId&&s.sessionId===sessionId&&s.role===role;};
  let client,begun=false,committing=false,discard=true,baseline;
  const clean=async()=>{const q=await client.query(context),x=q?.rows?.[0];const ok=q?.rows?.length===1&&x.fresh_statement===true&&x.role==='pkaa_dispute_intake'&&x.login===loginName&&x.claims===null&&x.sub===null&&x.claim_role===null;if(!ok)return false;const settings=[x.statement_timeout,x.lock_timeout,x.idle_timeout];if(settings.some(v=>typeof v!=='string'))return false;if(!baseline){baseline=settings;return true;}return settings.every((v,i)=>v===baseline[i]);};
  const command=async(s,expected)=>{if((await client.query(s))?.command!==expected)throw Error('Unconfirmed transaction');};
  try{
   if(!await valid())return unavailable();
   client=await checkout();
   if(!await clean())throw Error('Unsafe checkout');
   await command('begin','BEGIN');begun=true;
   await client.query("select set_config('statement_timeout','5s',true),set_config('lock_timeout','2s',true),set_config('idle_in_transaction_session_timeout','10s',true)");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false}),ownerId,'authenticated']);
   if(!await valid())throw Error('Session changed');
   const q=await client.query('select private.admit_recruitment_dispute($1::uuid,$2::text) as allowed',[sessionId,role]);
   if(q?.rows?.length!==1||typeof q.rows[0].allowed!=='boolean'||!await valid())throw Error('Admission unconfirmed');
   const allowed=q.rows[0].allowed;
   committing=true;await command('commit','COMMIT');begun=false;
   try{discard=!await clean();}catch{discard=true;}
   return allowed;
  }catch{
   if(begun&&!committing){try{await command('rollback','ROLLBACK');discard=!await clean();}catch{discard=true;}}
   return unavailable();
  }finally{if(client)try{await client.release(discard);}catch{/* Pool must guarantee disposal. Never retry admission. */}}
 };
}
