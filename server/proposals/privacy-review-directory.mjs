// Inactive private administrator directory. No hosted connection or deletion.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const states=new Set(['pending_review','under_review','closed_without_action']);
const types=new Set(['account-erasure-review','data-access-review','data-correction-review']);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const after=(a,b)=>b.created_at<a.created_at||b.created_at===a.created_at&&(b.owner_id<a.owner_id||b.owner_id===a.owner_id&&b.request_id<a.request_id);
export function createPrivacyReviewDirectory({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(fn=>typeof fn!=='function'))throw Error('Trusted directory dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async function list(credential,actorId,filter={}){
  if(enabled!==true)throw Error('Privacy directory unavailable');
  if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['state','type','ownerId','cursor','limit'].includes(k)))throw Error('Invalid privacy directory filter');
  const {state=null,type=null,ownerId=null,cursor=null,limit=25}=filter;
  if(!id(actorId)||state!==null&&!states.has(state)||type!==null&&!types.has(type)||ownerId!==null&&!id(ownerId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!id(cursor?.owner_id)||!id(cursor?.request_id)||!stamp(cursor?.created_at)))throw Error('Invalid privacy directory filter');
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    const response=await db.query("select owner_id,request_id,request_type,state,to_char(created_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') as created_at from private.privacy_review_requests where ($1::text is null or state=$1) and ($2::text is null or request_type=$2) and ($3::uuid is null or owner_id=$3) and owner_id<>$4::uuid and ($5::timestamptz is null or (created_at,owner_id,request_id)<($5,$6::uuid,$7::uuid)) order by created_at desc,owner_id desc,request_id desc limit $8",[state,type,ownerId,actorId,cursor?.created_at??null,cursor?.owner_id??null,cursor?.request_id??null,limit+1]);
    const rows=response?.rows;
    if(!Array.isArray(rows)||rows.length>limit+1)throw Error('Directory result unconfirmed');
    const seen=new Set();
    for(let i=0;i<rows.length;i++){
     const r=rows[i];
     if(!id(r?.owner_id)||!id(r.request_id)||r.owner_id===actorId||seen.has(r.owner_id+':'+r.request_id)||!types.has(r.request_type)||!states.has(r.state)||!stamp(r.created_at)||state!==null&&state!==r.state||type!==null&&type!==r.request_type||ownerId!==null&&ownerId!==r.owner_id||i>0&&!after(rows[i-1],r)||cursor&&!after(cursor,r))throw Error('Invalid privacy directory row');
     seen.add(r.owner_id+':'+r.request_id);
    }
    const check=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
    if(check?.rows?.length!==1||check.rows[0].actor!==actorId||check.rows[0].active!==true||check.rows[0].administrator!==true)throw Error('Administrator authorization changed');
    const page=rows.slice(0,limit),last=page.at(-1);
    return {records:page.map(r=>({ownerId:r.owner_id,requestId:r.request_id,type:r.request_type,reviewState:r.state,createdAt:r.created_at})),nextCursor:rows.length>limit?{owner_id:last.owner_id,request_id:last.request_id,created_at:last.created_at}:null,deletionEnabled:false};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
