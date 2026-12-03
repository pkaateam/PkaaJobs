// Inactive owner-scoped persistence adapter; trusted server connection only.
// No hosted database connection or account erasure capability.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const types=new Set(['account-erasure-review','data-access-review','data-correction-review']);
const states={pending_review:'pending_review',under_review:'under_review',closed_without_action:'closed'};
// Called only inside the verified owner transaction. Quota consumption and intake commit together.
export async function consumePrivacyIntakeQuota(db,{ownerId,sessionId,operation}={}){
 if(!id(ownerId)||!id(sessionId)||operation!=='privacy-submit')throw Error('Invalid quota scope');
 const r=await db.query('select private.consume_privacy_intake_quota($1::uuid) as allowed',[ownerId]);
 if(r?.rows?.length!==1||typeof r.rows[0].allowed!=='boolean')throw Error('Quota unconfirmed');
 return r.rows[0].allowed;
}
export async function consumePrivacyReadQuota(db,{ownerId,sessionId,operation}={}){
 if(!id(ownerId)||!id(sessionId)||!['privacy-status','profile-export'].includes(operation))throw Error('Invalid read quota scope');
 const r=await db.query('select private.consume_privacy_read_quota($1::uuid,$2::text) as allowed',[ownerId,operation]);
 if(r?.rows?.length!==1||typeof r.rows[0].allowed!=='boolean')throw Error('Read quota unconfirmed');
 return r.rows[0].allowed;
}
export function createUserPrivacyStore({enabled=false,connect,verifyCredential,now=Date.now,admit=consumePrivacyIntakeQuota}={}){
 if([connect,verifyCredential,now,admit].some(f=>typeof f!=='function'))throw Error('Trusted privacy storage dependencies required');
 async function run(input,work){
  if(enabled!==true||!id(input?.ownerId)||!id(input.sessionId)||typeof input.credential!=='string'||!input.credential||input.credential.length>16384)throw Error('Privacy storage unavailable');
  const {ownerId,sessionId,credential}=input;
  const verify=async()=>{const c=await verifyCredential(credential);if(c?.sub!==ownerId||c.session_id!==sessionId||c.role!=='authenticated'||c.is_anonymous!==false||!Number.isSafeInteger(c.exp)||c.exp<=now()/1000)throw Error('Identity unavailable');};
  await verify();const db=await connect();let started=false,committed=false;
  try{
   const begin=await db.query('begin');
   if(begin?.command!=='BEGIN')throw Error('Transaction start unconfirmed');
   started=true;
   await db.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false}),ownerId,'authenticated']);
   const user=await db.query('select id from auth.users where id=$1::uuid for update',[ownerId]);if(user?.rows?.length!==1||user.rows[0].id!==ownerId)throw Error('Owner unavailable');
   const session=await db.query('select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share',[sessionId,ownerId]);if(session?.rows?.length!==1||session.rows[0].id!==sessionId)throw Error('Session unavailable');
   const check=async()=>{await verify();const r=await db.query("select auth.uid() as actor, private.account_access_allowed() as active, exists(select 1 from public.user_roles where user_id=$1::uuid and role in ('candidate','employer')) as eligible, exists(select 1 from auth.sessions where id=$2::uuid and user_id=$1::uuid) as session",[ownerId,sessionId]);const row=r?.rows?.[0];if(r?.rows?.length!==1||row.actor!==ownerId||row.active!==true||row.eligible!==true||row.session!==true)throw Error('Owner authorization changed');};
   await check();const result=await work(db);await check();
   if((await db.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
   started=false;committed=true;return result;
  }catch{if(started)try{await db.query('rollback');}catch{}throw Error('Privacy transaction unconfirmed');}
  finally{await db.release(!committed);}
 }
 return Object.freeze({
  submitReview:async input=>{
   if(!id(input?.requestId)||!types.has(input?.type))throw Error('Invalid privacy request type');
   return run(input,async db=>{
    const {ownerId,sessionId,requestId,type}=input;
    const found=await db.query('select owner_id,request_id,request_type,state from private.privacy_review_requests where owner_id=$1::uuid and request_id=$2::uuid for update',[ownerId,requestId]);
    if(!Array.isArray(found?.rows)||found.rows.length>1)throw Error('Unconfirmed lookup');
    if(found.rows.length===1){const r=found.rows[0];if(r.owner_id!==ownerId||r.request_id!==requestId||!Object.hasOwn(states,r.state))throw Error('Unconfirmed ownership');if(r.request_type!==type)return {outcome:'conflict'};return {outcome:'existing',ownerId,requestId,type,state:'pending_review'};}
    // Trusted admission must atomically consume a durable owner-scoped quota in this transaction.
    if(await admit(db,{ownerId,sessionId,operation:'privacy-submit'})!==true)return {outcome:'rate_limited'};
    const result=await db.query("insert into private.privacy_review_requests(owner_id,request_id,request_type) values($1::uuid,$2::uuid,$3) returning owner_id,request_id,request_type,state",[ownerId,requestId,type]);
    const r=result?.rows?.[0];if(result?.rows?.length!==1||r.owner_id!==ownerId||r.request_id!==requestId||r.request_type!==type||r.state!=='pending_review')throw Error('Intake unconfirmed');
    return {outcome:'created',ownerId,requestId,type,state:'pending_review'};
   });
  },
  admitRead:async input=>run(input,db=>consumePrivacyReadQuota(db,input)),
  readOwnProfile:async input=>run(input,async db=>{
   // Fixed projection, not SELECT *. Never return credentials, roles, avatar URLs or documents.
   const r=await db.query('select id,full_name,phone,location,bio,discipline,experience,education,employment_history,skills,qualifications,job_preferences from public.profiles where id=$1::uuid',[input.ownerId]);
   if(r?.rows?.length!==1||r.rows[0].id!==input.ownerId)throw Error('Profile ownership unconfirmed');
   const row={id:input.ownerId};
   for(const key of ['full_name','phone','location','bio','discipline','experience','education','employment_history','skills','qualifications','job_preferences']){
    if(!Object.hasOwn(r.rows[0],key))throw Error('Profile projection incomplete');
    row[key]=r.rows[0][key];
   }
   return row;
  }),
  readStatus:async input=>{
   if(!id(input?.requestId))throw Error('Invalid request identity');
   return run(input,async db=>{
   const {ownerId,requestId}=input;
   const result=await db.query("select r.owner_id,r.request_id,r.request_type,r.state,r.created_at,greatest(r.created_at,coalesce((select max(e.created_at) from private.privacy_review_events e where e.owner_id=r.owner_id and e.request_id=r.request_id),r.created_at)) as updated_at from private.privacy_review_requests r where r.owner_id=$1::uuid and r.request_id=$2::uuid",[ownerId,requestId]);
   if(!Array.isArray(result?.rows)||result.rows.length>1)throw Error('Unconfirmed lookup');
   if(!result.rows.length)return null;
   const r=result.rows[0];if(r.owner_id!==ownerId||r.request_id!==requestId||!types.has(r.request_type)||!Object.hasOwn(states,r.state))throw Error('Unconfirmed status');
   return {ownerId,requestId,type:r.request_type,state:states[r.state],createdAt:new Date(r.created_at).toISOString(),updatedAt:new Date(r.updated_at).toISOString()};
  });
  }
 });
}
