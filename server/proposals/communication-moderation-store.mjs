// Review-only moderation store. No account mutation or message deletion.
// connect must be a reviewed least-privilege server connection.
import {createVerifiedTransaction} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const time=c=>"pg_catalog.to_char("+c+" at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')";
const states=['pending','resolved','dismissed'],categories=['spam','harassment','fraud','inappropriate','other'];
const cursor=v=>v===null||v&&Object.keys(v).sort().join(',')==='created_at,id'&&id(v.id)&&stamp(v.created_at);
const reason=v=>typeof v==='string'&&v.trim().length>0&&[...v].length<=1000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(v);
export function createCommunicationModerationStore({enabled=false,scopedLocks=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted moderation store required');
 async function run(scope,work){
  const {credential,ownerId,sessionId}=scope;
  if(enabled!==true||!id(ownerId)||!id(sessionId)||typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))throw Error('Moderation unavailable');
  if(scopedLocks===true){
   const verify=async()=>{
    const c=await verifyCredential(credential);
    if(c?.sub!==ownerId||c.session_id!==sessionId||c.role!=='authenticated'||c.is_anonymous!==false||!Number.isSafeInteger(c.exp)||c.exp<=now()/1000)throw Error('Moderator identity unconfirmed');
   };
   await verify();const client=await connect();let started=false,committed=false;
   try{
    await client.query('begin');started=true;
    await client.query("set local statement_timeout = '5s'");
    await client.query("set local lock_timeout = '3s'");
    await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false}),ownerId,'authenticated']);
    const check=async()=>{
     const r=await client.query('select private.communication_lock_moderator_session($1::uuid) as active',[sessionId]);
     if(r?.rows?.length!==1||r.rows[0].active!==true)throw Error('Moderator session unavailable');
    };
    await check();const result=await work(client);await verify();await check();
    if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
    started=false;committed=true;return result;
   }catch{if(started){try{await client.query('rollback');}catch{}}throw Error('Moderation operation unconfirmed');}
   finally{await client.release(!committed);}
  }
  const verify=async token=>{const c=await verifyCredential(token);if(c?.session_id!==sessionId)throw Error('Session changed');return c;};
  const execute=createVerifiedTransaction({verifyCredential:verify,now,requireLiveSession:true});
  const client=await connect();let committed=false;
  try{
   const result=await execute(client,credential,ownerId,async c=>{
    await c.query("set local statement_timeout = '5s'");
    await c.query("set local lock_timeout = '3s'");
    const lock=await c.query("select user_id from public.user_roles where user_id=$1::uuid and role='admin' for share",[ownerId]);
    if(lock?.rows?.length!==1||lock.rows[0].user_id!==ownerId)throw Error('Moderator role unavailable');
    return work(c);
   });
   committed=true;return result;
  }finally{await client.release(!committed);}
 }
 async function list(scope){
  const {ownerId,status,category,before,limit}=scope;
  if(status!==null&&!states.includes(status)||category!==null&&!categories.includes(category)||!cursor(before)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid filters');
  return run(scope,async c=>{
   const r=await c.query("select id,message_id,category,status,"+time('created_at')+" as created_at from public.application_message_reports where ($1::text is null or status=$1) and ($2::text is null or category=$2) and ($3::timestamptz is null or (created_at,id)<($3::timestamptz,$4::uuid)) order by created_at desc,id desc limit $5",[status,category,before?.created_at??null,before?.id??null,limit]);
   if(!Array.isArray(r?.rows)||r.rows.length>limit)throw Error('Invalid moderation queue');
   return {status:'ok',ownerId,rows:r.rows};
  });
 }
 async function evidence(scope){
  const {ownerId,reportId}=scope;if(!id(reportId))throw Error('Invalid report');
  return run(scope,async c=>{
   // The database routine exposes only the explicitly reported message.
   const r=await c.query("select e->>'report_id' as report_id,e->>'message_id' as message_id,e->>'sender_id' as sender_id,e->>'body' as body,"+time("(e->>'created_at')::timestamptz")+" as created_at from (select private.application_message_report_evidence($1::uuid) as e) q",[reportId]);
   if(r?.rows?.length!==1||r.rows[0].report_id!==reportId)throw Error('Evidence unconfirmed');
   const {message_id,sender_id,body,created_at}=r.rows[0];
   return {status:'ok',ownerId,reportId,message:{message_id,sender_id,body,created_at}};
  });
 }
 async function readEvent(c,reportId){
  const r=await c.query("select id,report_id,reviewer_id,decision,"+time('created_at')+" as created_at from public.application_message_report_events where report_id=$1::uuid",[reportId]);
  if(!Array.isArray(r?.rows)||r.rows.length>1)throw Error('Invalid audit event');
  return r.rows[0]??null;
 }
 async function audit(scope){
  const {ownerId,reportId}=scope;if(!id(reportId))throw Error('Invalid report');
  return run(scope,async c=>{const event=await readEvent(c,reportId);return event?{status:'ok',ownerId,reportId,event}:{status:'not_found'};});
 }
 async function resolve(scope){
  const {ownerId,reportId,decision,reason:why}=scope;
  if(!id(reportId)||!['resolved','dismissed'].includes(decision)||!reason(why))throw Error('Invalid review decision');
  return run(scope,async c=>{
   const lock=await c.query(scopedLocks===true?'select id,status from private.communication_lock_report($1::uuid)':"select id,status from public.application_message_reports where id=$1::uuid for update",[reportId]);
   if(lock?.rows?.length!==1)return {status:'not_found'};
   if(lock.rows[0].id!==reportId||lock.rows[0].status!=='pending')return {status:'conflict'};
   const r=await c.query("select private.resolve_application_message_report($1::uuid,$2::text,$3::text) as report_id",[reportId,decision,why.trim()]);
   if(r?.rows?.length!==1||r.rows[0].report_id!==reportId)throw Error('Decision unconfirmed');
   const event=await readEvent(c,reportId);
   if(!event||event.report_id!==reportId||event.reviewer_id!==ownerId||event.decision!==decision)throw Error('Audit unconfirmed');
   return {status:'recorded',ownerId,reportId,event,accountChanged:false,messageDeleted:false};
  });
 }
 return Object.freeze({list,evidence,resolve,audit});
}
