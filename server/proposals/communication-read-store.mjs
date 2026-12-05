// Review-only participant read adapters; no connection credentials or grants.
// Dedicated server role must be reviewed before enabling. Inbox pages are live
// and do not guarantee a fixed snapshot across requests.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const cursor=v=>v===null||v&&Object.keys(v).sort().join(',')==='created_at,id'&&id(v.id)&&stamp(v.created_at);
const time=column=>"pg_catalog.to_char("+column+" at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
export function createCommunicationReadStore({enabled=false,scopedLocks=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted communication store required');
 async function run(scope,applicationId,work){
  const {credential,ownerId,sessionId,role}=scope;
  if(enabled!==true||typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential)||!id(ownerId)||!id(sessionId)||!['candidate','employer'].includes(role))throw Error('Communication store unavailable');
  const valid=c=>c?.sub===ownerId&&c.session_id===sessionId&&c.role==='authenticated'&&c.is_anonymous===false&&Number.isSafeInteger(c.exp)&&c.exp>now()/1000;
  if(!valid(await verifyCredential(credential)))throw Error('Participant identity unconfirmed');
  const client=await connect();let started=false,committed=false;
  const one=async(sql,args)=>{const r=await client.query(sql,args);return r?.rows?.length===1?r.rows[0]:null;};
  try{
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false}),ownerId,'authenticated']);
   let participantId=null;
   if(scopedLocks===true){
    if((await one('select private.communication_lock_participant_session($1::uuid,$2::text) as active',[sessionId,role]))?.active!==true)throw Error('Session unavailable');
    if(applicationId!==null){
     const app=await one('select id,applicant_id,owner_id from private.communication_lock_application($1::uuid,$2::text)',[applicationId,role]);
     participantId=role==='candidate'?app?.owner_id:app?.applicant_id;
     if(app?.id!==applicationId||!id(participantId)||participantId===ownerId||(role==='candidate'?app.applicant_id!==ownerId:app.owner_id!==ownerId))throw Error('Conversation unavailable');
    }
   }else{
   if((await one('select id from auth.users where id=$1::uuid for update',[ownerId]))?.id!==ownerId)throw Error('Account unavailable');
   if((await one('select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share',[sessionId,ownerId]))?.id!==sessionId)throw Error('Session unavailable');
   if((await one('select user_id from public.user_roles where user_id=$1::uuid and role::text=$2 for share',[ownerId,role]))?.user_id!==ownerId)throw Error('Role unavailable');
   if(applicationId!==null){
    const a=await one("select a.id,a.applicant_id,c.owner_id from public.applications a join public.jobs j on j.id=a.job_id and j.company_id=a.company_id join public.companies c on c.id=j.company_id and c.owner_id=j.created_by where a.id=$1::uuid and a.status<>'draft' and c.verification_status='verified' and (($3='candidate' and a.applicant_id=$2::uuid) or ($3='employer' and c.owner_id=$2::uuid and a.applicant_id<>$2::uuid)) for share of a,j,c",[applicationId,ownerId,role]);
    participantId=role==='candidate'?a?.owner_id:a?.applicant_id;
    if(a?.id!==applicationId||!id(participantId)||participantId===ownerId)throw Error('Conversation unavailable');
   }
   }
   const check=async()=>{
    if(scopedLocks===true){
     if((await one('select private.communication_lock_participant_session($1::uuid,$2::text) as active',[sessionId,role]))?.active!==true)throw Error('Session unavailable');
     if(applicationId!==null&&(await one('select private.can_access_application_message($1::uuid,false) as permitted',[applicationId]))?.permitted!==true)throw Error('Participant authorization changed');
     return;
    }
    const r=await one("select auth.uid() as actor,private.account_access_allowed() as active,exists(select 1 from auth.sessions where id=$2::uuid and user_id=$1::uuid) as session,exists(select 1 from public.user_roles where user_id=$1::uuid and role::text=$3) as role_ok,case when $4::uuid is null then true else private.can_access_application_message($4::uuid,false) end as permitted",[ownerId,sessionId,role,applicationId]);
    if(r?.actor!==ownerId||r.active!==true||r.session!==true||r.role_ok!==true||r.permitted!==true)throw Error('Participant authorization changed');
   };
   await check();const result=await work(client,participantId);
   if(!valid(await verifyCredential(credential)))throw Error('Credential changed');
   await check();
   if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
   started=false;committed=true;return result;
  }catch{if(started){try{await client.query('rollback');}catch{}}throw Error('Communication operation unconfirmed');}
  finally{await client.release(!committed);}
 }
 const pageInput=(before,limit,max)=>{if(!cursor(before)||!Number.isInteger(limit)||limit<1||limit>max)throw Error('Invalid page');};
 async function readPage(scope){
  const {applicationId,before,limit,ownerId}=scope;if(!id(applicationId))throw Error('Invalid application');pageInput(before,limit,51);
  return run(scope,applicationId,async(client,participantId)=>{
   const result=await client.query("select id,application_id,sender_id,body,"+time('created_at')+" as created_at from public.application_messages where application_id=$1::uuid and sender_id in ($2::uuid,$3::uuid) and ($4::timestamptz is null or (created_at,id)<($4::timestamptz,$5::uuid)) order by created_at desc,id desc limit $6",[applicationId,ownerId,participantId,before?.created_at??null,before?.id??null,limit]);
   if(!Array.isArray(result?.rows)||result.rows.length>limit)throw Error('Invalid page result');
   return {ownerId,applicationId,participantId,messages:result.rows};
  });
 }
 async function readInbox(scope){
  const {before,limit,ownerId}=scope;pageInput(before,limit,50);
  return run(scope,null,async client=>{
   const r=await client.query("select application_id,last_message_id,"+time('last_message_at')+" as last_message_at,unread_count::text from private.application_message_inbox_for_role($1::text,$2::timestamptz,$3::uuid,$4::integer)",[scope.role,before?.created_at??null,before?.id??null,limit]);
   if(!Array.isArray(r?.rows)||r.rows.length>limit)throw Error('Invalid inbox result');
   const rows=r.rows.map(x=>{const n=Number(x.unread_count);if(typeof x.unread_count!=='string'||!/^(0|[1-9]\d*)$/.test(x.unread_count)||!Number.isSafeInteger(n))throw Error('Invalid unread count');return {application_id:x.application_id,last_message_id:x.last_message_id,last_message_at:x.last_message_at,unread_count:n};});
   // Recheck each returned thread against current authorization.
   for(const row of rows){if(scopedLocks===true){
    const lock=await client.query('select id,applicant_id,owner_id from private.communication_lock_application($1::uuid,$2::text)',[row.application_id,scope.role]);
    const app=lock?.rows?.[0];
    if(lock?.rows?.length!==1||app?.id!==row.application_id||(scope.role==='candidate'?app.applicant_id!==ownerId:app.owner_id!==ownerId))throw Error('Inbox permission changed');
    continue;
   }const a=await client.query("select private.can_access_application_message(a.id,false) and (($3='candidate' and a.applicant_id=$2::uuid and c.owner_id<>$2::uuid) or ($3='employer' and c.owner_id=$2::uuid and a.applicant_id<>$2::uuid)) as permitted from public.applications a join public.jobs j on j.id=a.job_id and j.company_id=a.company_id join public.companies c on c.id=j.company_id and c.owner_id=j.created_by where a.id=$1::uuid for share of a,j,c",[row.application_id,ownerId,scope.role]);if(a?.rows?.length!==1||a.rows[0].permitted!==true)throw Error('Inbox permission changed');}
   return {ownerId,rows};
  });
 }
 async function markRead(scope){
  const {applicationId,messageIds,ownerId}=scope;
  if(!id(applicationId)||!Array.isArray(messageIds)||messageIds.length<1||messageIds.length>50||!messageIds.every(id)||new Set(messageIds).size!==messageIds.length)throw Error('Invalid read batch');
  return run(scope,applicationId,async client=>{
   const r=await client.query('select private.mark_application_messages_read($1::uuid,$2::uuid[]) as marked',[applicationId,messageIds]);
   const marked=r?.rows?.[0]?.marked;if(r?.rows?.length!==1||!Number.isInteger(marked)||marked<0||marked>messageIds.length)throw Error('Read marker unconfirmed');
   return {status:'recorded',ownerId,applicationId,marked};
  });
 }
 async function applySafety(scope){
  const {applicationId,ownerId,action,messageId,category,reason}=scope;
  if(!id(applicationId)||!['status','block','unblock','report'].includes(action))throw Error('Invalid safety action');
  if(action==='report'&&(!id(messageId)||!['spam','harassment','fraud','inappropriate','other'].includes(category)||typeof reason!=='string'||!reason.trim()||[...reason].length>1000||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(reason)))throw Error('Invalid report');
  return run(scope,applicationId,async(client,participantId)=>{
   // Coordinate with the message submission adapter before checking/writing
   // blocks. Direct table mutations remain outside this lock contract.
   await client.query("select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pkaa-communication:'||$1::uuid::text,0))",[applicationId]);
   if(action==='report'){
    const r=await client.query("select id from public.application_messages where id=$1::uuid and application_id=$2::uuid and sender_id=$3::uuid"+(scopedLocks===true?'':' for share'),[messageId,applicationId,participantId]);
    if(r?.rows?.length!==1||r.rows[0].id!==messageId)return {status:'denied'};
    const result=await client.query("insert into public.application_message_reports(message_id,reporter_id,category,reason) values($1::uuid,$2::uuid,$3::text,$4::text) on conflict(message_id,reporter_id) do nothing returning id",[messageId,ownerId,category,reason.trim()]);
    if(!Array.isArray(result?.rows)||result.rows.length>1)throw Error('Report unconfirmed');
    if(!result.rows.length)return {status:'conflict'};
    if(!id(result.rows[0].id))throw Error('Invalid report receipt');
    return {status:'recorded',ownerId,applicationId,messageId,reportId:result.rows[0].id};
   }
   if(action==='block')await client.query("insert into public.application_message_blocks(application_id,blocker_id) values($1::uuid,$2::uuid) on conflict(application_id,blocker_id) do nothing",[applicationId,ownerId]);
   if(action==='unblock')await client.query("delete from public.application_message_blocks where application_id=$1::uuid and blocker_id=$2::uuid",[applicationId,ownerId]);
   const state=await client.query("select exists(select 1 from public.application_message_blocks where application_id=$1::uuid and blocker_id=$2::uuid) as own_blocked",[applicationId,ownerId]);
   const ownBlocked=state?.rows?.[0]?.own_blocked;
   if(state?.rows?.length!==1||typeof ownBlocked!=='boolean'||action==='block'&&!ownBlocked||action==='unblock'&&ownBlocked)throw Error('Block state unconfirmed');
   return {status:'ok',ownerId,applicationId,ownBlocked};
  });
 }
 async function lookupReceipt(scope){
  const {applicationId,requestId,ownerId,sessionId,role}=scope;
  if(scopedLocks!==true||!id(applicationId)||!id(requestId))throw Error('Receipt unavailable');
  return run(scope,applicationId,async client=>{
   const r=await client.query('select private.communication_message_receipt($1::uuid,$2::text,$3::uuid,$4::uuid) as receipt',[sessionId,role,applicationId,requestId]);
   const x=r?.rows?.[0]?.receipt;
   if(r?.rows?.length!==1||x?.applicationId!==applicationId||x.requestId!==requestId||!['recorded','unconfirmed'].includes(x.status)||(x.status==='recorded'?!id(x.messageId):x.messageId!==null)||x.deliveryConfirmed!==false||x.readConfirmed!==false)throw Error('Receipt unavailable');
   return {ownerId,applicationId,requestId,status:x.status,messageId:x.messageId,deliveryConfirmed:false,readConfirmed:false};
  });
 }
 return Object.freeze({readPage,readInbox,markRead,applySafety,lookupReceipt});
}
