// Review-only server transaction adapter. No deployed connection or grants.
// connect must provide a dedicated, least-privilege server role with the
// reviewed SQL capabilities; never a browser connection or generic service key.
// The existing direct insert/block paths and concurrent block changes remain
// release gates; these locks do not serialize uncoordinated block inserts.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createApplicationMessageTransaction({enabled=false,scopedLocks=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted communication transaction configuration required');
 return async function submit({credential,ownerId,sessionId,role,applicationId,requestId,body}={}){
  if(enabled!==true)throw Error('Communication transaction unavailable');
  if(typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential)||![ownerId,sessionId,applicationId,requestId].every(uuid)||!['candidate','employer'].includes(role)||typeof body!=='string'||!body.trim()||[...body].length>2000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(body))throw Error('Invalid communication request');
  const claims=await verifyCredential(credential);
  const active=()=>claims?.sub===ownerId&&claims.session_id===sessionId&&claims.role==='authenticated'&&claims.is_anonymous===false&&Number.isSafeInteger(claims.exp)&&claims.exp>now()/1000;
  if(!active())throw Error('Communication identity unconfirmed');
  const client=await connect();let started=false,committed=false;
  const one=async(sql,params)=>{const r=await client.query(sql,params);return r?.rows?.length===1?r.rows[0]:null;};
  try{
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false}),ownerId,'authenticated']);
   let app;
   if(scopedLocks===true){
    if((await one('select private.communication_lock_participant_session($1::uuid,$2::text) as active',[sessionId,role]))?.active!==true)throw Error('Session unavailable');
    app=await one('select id,owner_id,applicant_id from private.communication_lock_application($1::uuid,$2::text)',[applicationId,role]);
   }else{
   if((await one('select id from auth.users where id=$1::uuid for update',[ownerId]))?.id!==ownerId)throw Error('Account unavailable');
   if((await one('select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share',[sessionId,ownerId]))?.id!==sessionId)throw Error('Session unavailable');
   if((await one('select user_id from public.user_roles where user_id=$1::uuid and role::text=$2 for share',[ownerId,role]))?.user_id!==ownerId)throw Error('Role unavailable');
   // Lock only an application already scoped to this actor and role.
   app=await one("select a.id,c.owner_id,a.applicant_id from public.applications a join public.jobs j on j.id=a.job_id and j.company_id=a.company_id join public.companies c on c.id=j.company_id and c.owner_id=j.created_by where a.id=$1::uuid and c.verification_status='verified' and (($3='candidate' and a.applicant_id=$2::uuid) or ($3='employer' and c.owner_id=$2::uuid and a.applicant_id<>$2::uuid)) for share of a,j,c",[applicationId,ownerId,role]);
   }
   if(app?.id!==applicationId||(role==='candidate'?app.applicant_id!==ownerId:app.owner_id!==ownerId))throw Error('Application unavailable');
   // Shared transaction lock with the safety adapter. Check blocks in a
   // subsequent read-committed statement after obtaining the lock.
   await client.query("select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pkaa-communication:'||$1::uuid::text,0))",[applicationId]);
   const check=async()=>{
    if(scopedLocks===true){
     const fresh=await verifyCredential(credential);
     if(fresh?.sub!==ownerId||fresh.session_id!==sessionId||fresh.role!=='authenticated'||fresh.is_anonymous!==false||!Number.isSafeInteger(fresh.exp)||fresh.exp<=now()/1000||!active())throw Error('Communication authorization changed');
     if((await one('select private.communication_lock_participant_session($1::uuid,$2::text) as active',[sessionId,role]))?.active!==true)throw Error('Session unavailable');
     const access=await one('select private.can_access_application_message($1::uuid,true) as can_send',[applicationId]);
     if(typeof access?.can_send!=='boolean')throw Error('Communication authorization changed');
     return access.can_send;
    }
    const r=await one("select auth.uid() as actor,private.account_access_allowed() as active,exists(select 1 from auth.sessions where id=$2::uuid and user_id=$1::uuid) as session,exists(select 1 from public.user_roles where user_id=$1::uuid and role::text=$3) as role_ok,private.can_access_application_message($4::uuid,true) as can_send",[ownerId,sessionId,role,applicationId]);
    if(!active()||r?.actor!==ownerId||r.active!==true||r.session!==true||r.role_ok!==true||typeof r.can_send!=='boolean')throw Error('Communication authorization changed');
    return r.can_send;
   };
   let result={status:'denied'};
   if(await check()){
    const r=await one('select private.record_application_message($1::uuid,$2::uuid,$3::text) as result',[applicationId,requestId,body]);
    result=r?.result;
    if(!['recorded','replayed','conflict','denied'].includes(result?.status))throw Error('Unconfirmed message result');
    if(['recorded','replayed'].includes(result.status)){
     const m=result.message;
     if(result.requestId!==requestId||!uuid(m?.id)||m.application_id!==applicationId||m.sender_id!==ownerId||m.body!==body||typeof m.created_at!=='string')throw Error('Unconfirmed message identity');
    }
    if(!await check())throw Error('Communication permission changed');
   }
   const confirmation=await client.query('commit');
   if(confirmation?.command!=='COMMIT')throw Error('Commit unconfirmed');
   started=false;committed=true;return result;
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   throw Error('Communication transaction unconfirmed');
  }finally{await client.release(!committed);}
 };
}
