// Review-only. verifyClaims must cryptographically verify the raw credential independently.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const context="select (transaction_timestamp() = statement_timestamp()) as fresh_statement,current_user::text as role,session_user::text as login,nullif(current_setting('request.jwt.claims',true),'') as claims,nullif(current_setting('request.jwt.claim.sub',true),'') as sub,nullif(current_setting('request.jwt.claim.role',true),'') as claim_role,current_setting('statement_timeout') as s,current_setting('lock_timeout') as l,current_setting('idle_in_transaction_session_timeout') as i";
export function createDisputeIdentityLookup(options={}){return createLookup(options,false);}
// Advisory only: callers must still enforce locked single-role authorization at mutation time.
export function createDisputeIdentitySnapshotLookup(options={}){return createLookup(options,true);}
function createLookup({enabled=false,checkout,verifyClaims,loginName,now=Date.now}={},snapshot){
 return async ({credential,ownerId,sessionId}={})=>{
  if(enabled!==true||typeof checkout!=='function'||typeof verifyClaims!=='function'||typeof loginName!=='string'||!/^pkaa_dispute_[a-z0-9_]+$/.test(loginName)||!uuid(ownerId)||!uuid(sessionId)||typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))return null;
  let p,begun=false,discard=true,baseline;
  const valid=async()=>{const c=await verifyClaims(credential);return c?.sub===ownerId&&c.session_id===sessionId&&c.role==='authenticated'&&c.is_anonymous===false&&Number.isSafeInteger(c.exp)&&c.exp>now()/1000;};
  const clean=async()=>{const q=await p.query(context),x=q?.rows?.[0];if(q?.rows?.length!==1||x.fresh_statement!==true||x.role!=='pkaa_dispute_intake'||x.login!==loginName||x.claims!==null||x.sub!==null||x.claim_role!==null)return false;const a=[x.s,x.l,x.i];if(a.some(v=>typeof v!=='string'))return false;if(!baseline){baseline=a;return true;}return a.every((v,i)=>v===baseline[i]);};
  const command=async(s,tag)=>{if((await p.query(s))?.command!==tag)throw Error('Unconfirmed transaction');};
  try{
   if(!await valid())return null;
   p=await checkout();if(!await clean())return null;
   await command('begin','BEGIN');begun=true;
   await p.query("select set_config('statement_timeout','5s',true),set_config('lock_timeout','2s',true),set_config('idle_in_transaction_session_timeout','10s',true)");
   await p.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false}),ownerId,'authenticated']);
   const q=await p.query(snapshot?'select private.recruitment_dispute_identity_snapshot($1::uuid) as identity':'select private.recruitment_dispute_identity($1::uuid) as identity',[sessionId]),x=q?.rows?.[0]?.identity;
   if(q?.rows?.length!==1||x?.ownerId!==ownerId||x.sessionId!==sessionId||x.active!==true||!Array.isArray(x.roles)||x.roles.length!==1||!['candidate','employer'].includes(x.roles[0])||!await valid())return null;
   begun=false;await command('rollback','ROLLBACK');discard=!await clean();
   return discard?null:{ownerId,sessionId,active:true,roles:[x.roles[0]]};
  }catch{return null;}
  finally{if(p){if(begun){try{await command('rollback','ROLLBACK');discard=!await clean();}catch{discard=true;}}try{await p.release(discard);}catch{/* Production pool disposal must be independently verified. */}}}
 };
}
