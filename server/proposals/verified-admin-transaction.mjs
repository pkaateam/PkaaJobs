// Server-only verified transaction prototype. Never expose this module as
// a general SQL executor. verifyCredential must independently validate the
// caller with Auth, including signature, issuer, expiry and session identity.
// This is a dependency contract, not a deployed Supabase Auth verifier.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&uuid.test(v);
export function createVerifiedTransaction({verifyCredential,now=Date.now}){
 if(typeof verifyCredential!=='function'||typeof now!=='function')throw Error('Trusted verifier required');
 return async function runVerifiedTransaction(client,credential,actorId,work){
  if(typeof client?.query!=='function'||typeof work!=='function'||!validId(actorId)||typeof credential!=='string'||!credential||credential.length>16384)throw Error('Invalid transaction request');
  const claims=await verifyCredential(credential);
  const active=()=>claims&&claims.sub===actorId&&validId(claims.session_id)&&claims.role==='authenticated'&&claims.is_anonymous===false&&Number.isSafeInteger(claims.exp)&&claims.exp>now()/1000;
  if(!active())throw Error('Administrator identity unconfirmed');
  let started=false;
  try{
   // Use transaction-local settings only. Do not persist raw JWT or claims
   // received directly from the browser; pass minimal verified identity.
   await client.query('begin');
   started=true;
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:actorId,session_id:claims.session_id,role:'authenticated',is_anonymous:false}),actorId,'authenticated']);
   const check=await client.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
   if(!active()||check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization denied');
   const result=await work(client);
   if(!active())throw Error('Administrator credential expired');
   await client.query('commit');
   started=false;
   return result;
  }catch{
   if(started){
    try{await client.query('rollback');}
    catch{throw Error('Transaction rollback unconfirmed; discard physical connection');}
   }
   throw Error('Administrator transaction unconfirmed');
  }
 };
}
