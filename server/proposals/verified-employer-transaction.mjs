// Server-only review transaction for employer quotes. No deployed connection.
// verifyCredential must independently validate signature, issuer, expiry and
// provider session policy. Never accept decoded browser claims as verification.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createVerifiedEmployerTransaction({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted employer transaction dependencies required');
 return async function run(credential,actorId,companyId,work){
  if(enabled!==true)throw Error('Employer transaction unavailable');
  if(typeof credential!=='string'||!credential||credential.length>16384||!uuid(actorId)||!uuid(companyId)||typeof work!=='function')throw Error('Invalid employer transaction request');
  const claims=await verifyCredential(credential);
  const sessionId=claims?.session_id,expires=claims?.exp;
  const active=()=>claims?.sub===actorId&&uuid(sessionId)&&claims.role==='authenticated'&&claims.is_anonymous===false&&Number.isSafeInteger(expires)&&expires>now()/1000;
  if(!active())throw Error('Employer identity unconfirmed');
  const client=await connect();let started=false,committed=false;
  try{
   await client.query('begin');started=true;
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:actorId,session_id:sessionId,role:'authenticated',is_anonymous:false}),actorId,'authenticated']);
   // Same account row lock order as ordinary account role changes.
   const user=await client.query('select id from auth.users where id=$1::uuid for update',[actorId]);
   if(user?.rows?.length!==1||user.rows[0].id!==actorId)throw Error('Account unavailable');
   const session=await client.query('select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share',[sessionId,actorId]);
   if(session?.rows?.length!==1||session.rows[0].id!==sessionId)throw Error('Session unavailable');
   const role=await client.query("select user_id from public.user_roles where user_id=$1::uuid and role='employer' for share",[actorId]);
   if(role?.rows?.length!==1||role.rows[0].user_id!==actorId)throw Error('Employer role unavailable');
   const company=await client.query("select id from public.companies where id=$1::uuid and owner_id=$2::uuid and verification_status='verified' for update",[companyId,actorId]);
   if(company?.rows?.length!==1||company.rows[0].id!==companyId)throw Error('Verified company unavailable');
   const check=async()=>{
    const result=await client.query("select auth.uid() as actor, private.account_access_allowed() as active, exists(select 1 from public.user_roles where user_id=$1::uuid and role='employer') as employer, exists(select 1 from auth.sessions where id=$2::uuid and user_id=$1::uuid) as session, exists(select 1 from public.companies where id=$3::uuid and owner_id=$1::uuid and verification_status='verified') as company",[actorId,sessionId,companyId]);
    const row=result?.rows?.[0];
    if(!active()||result?.rows?.length!==1||row.actor!==actorId||row.active!==true||row.employer!==true||row.session!==true||row.company!==true)throw Error('Employer authorization changed');
   };
   await check();const result=await work(client);await check();
   const confirmation=await client.query('commit');
   if(confirmation?.command!=='COMMIT')throw Error('Commit unconfirmed');
   started=false;committed=true;return result;
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   throw Error('Employer transaction unconfirmed');
  }finally{await client.release(!committed);}
 };
}
