// Server-only verified transaction prototype. Never expose this module as
// a general SQL executor. verifyCredential must independently validate the
// caller with Auth, including signature, issuer, expiry and session identity.
// This is a dependency contract, not a deployed Supabase Auth verifier.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&uuid.test(v);
// Connection identity is shared with the lock owner. An uncertain transaction
// must not return its physical connection to a reusable pool.
const poisonedClients=new WeakSet();
export const isTransactionConnectionPoisoned=client=>poisonedClients.has(client);
export function createVerifiedTransaction({verifyCredential,now=Date.now,requireLiveSession=false,scopedIdentityLocks=false}){
 if(typeof verifyCredential!=='function'||typeof now!=='function'||typeof scopedIdentityLocks!=='boolean'||(scopedIdentityLocks&&!requireLiveSession))throw Error('Trusted verifier required');
 return async function runVerifiedTransaction(client,credential,actorId,work){
  if(typeof client?.query!=='function'||typeof work!=='function'||!validId(actorId)||typeof credential!=='string'||!credential||credential.length>16384)throw Error('Invalid transaction request');
  if(isTransactionConnectionPoisoned(client))throw Error('Database connection unusable');
  const claims=await verifyCredential(credential);
  const active=()=>claims&&claims.sub===actorId&&validId(claims.session_id)&&claims.role==='authenticated'&&claims.is_anonymous===false&&Number.isSafeInteger(claims.exp)&&claims.exp>now()/1000;
  if(!active())throw Error('Administrator identity unconfirmed');
  const lockScoped=async()=>{const locked=await client.query('select private.lock_ai_administrator_identity() as allowed');if(!active()||locked?.rows?.length!==1||locked.rows[0]?.allowed!==true)throw Error('Administrator identity lock denied');};
  let started=false,committing=false;
  try{
   // Use transaction-local settings only. Do not persist raw JWT or claims
   // received directly from the browser; pass minimal verified identity.
   await client.query('begin');
   started=true;
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:actorId,session_id:claims.session_id,role:'authenticated',is_anonymous:false}),actorId,'authenticated']);
   if(scopedIdentityLocks){await lockScoped();}
   else if(requireLiveSession===true){
    const user=await client.query('select id from auth.users where id=$1::uuid for update',[actorId]);
    if(user?.rows?.length!==1||user.rows[0].id!==actorId)throw Error('Administrator account unavailable');
    const session=await client.query('select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share',[claims.session_id,actorId]);
    if(session?.rows?.length!==1||session.rows[0].id!==claims.session_id)throw Error('Administrator session unavailable');
   }
   if(!scopedIdentityLocks){
    const check=await client.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(!active()||check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization denied');
   }
   const result=await work(client);
   if(!active())throw Error('Administrator credential expired');
   if(requireLiveSession===true){
    const fresh=await verifyCredential(credential);
    if(fresh?.sub!==actorId||fresh.session_id!==claims.session_id||fresh.role!=='authenticated'||fresh.is_anonymous!==false||!Number.isSafeInteger(fresh.exp)||fresh.exp<=now()/1000)throw Error('Administrator credential changed');
    if(scopedIdentityLocks){await lockScoped();}
    else{
    const session=await client.query('select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share',[claims.session_id,actorId]);
    if(session?.rows?.length!==1||session.rows[0].id!==claims.session_id)throw Error('Administrator session unavailable');
    const final=await client.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(!active()||final?.rows?.length!==1||final.rows[0].actor!==actorId||final.rows[0].active!==true||final.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    }
   }
   committing=true;
   const committed=await client.query('commit');
   if(committed?.command!=='COMMIT')throw Error('Commit not confirmed');
   started=false;
   return result;
  }catch{
   if(!started||committing)poisonedClients.add(client);
   if(started){
    try{const rolledBack=await client.query('rollback');if(rolledBack?.command!=='ROLLBACK')throw Error('Rollback not confirmed');}
    catch{poisonedClients.add(client);throw Error('Transaction rollback unconfirmed; discard physical connection');}
   }
   throw Error('Administrator transaction unconfirmed');
  }
 };
}
