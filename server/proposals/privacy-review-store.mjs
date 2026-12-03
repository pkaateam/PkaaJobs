// Inactive administrator review adapter. No hosted connection or account deletion.
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const allowed=(prior,next,reason)=>prior==='pending_review'&&next==='under_review'&&reason==='review_started'||['pending_review','under_review'].includes(prior)&&next==='closed_without_action'&&['withdrawn','not_eligible','duplicate_request'].includes(reason);
export function createPrivacyReviewStore({enabled=false,connect,verifyCredential,now=Date.now}={}){
 if([connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted review dependencies required');
 const run=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 return async function review(credential,actorId,input){
  if(enabled!==true)throw Error('Privacy review unavailable');
  if(!uuid(actorId)||!uuid(input?.ownerId)||actorId===input.ownerId||!uuid(input?.requestId)||!uuid(input?.eventId)||!allowed(input.priorState,input.nextState,input.reasonCode))throw Error('Invalid review request');
  const {ownerId,requestId,eventId,priorState,nextState,reasonCode}=input;
  const client=await connect();let committed=false;
  try{
   const result=await run(client,credential,actorId,async db=>{
    const check=async()=>{
     const result=await db.query('select auth.uid() as actor, private.account_access_allowed() as active, private.is_admin() as administrator');
     const row=result?.rows?.[0];
     if(result?.rows?.length!==1||row.actor!==actorId||row.active!==true||row.administrator!==true)throw Error('Administrator authorization changed');
    };
    const locked=await db.query('select owner_id,request_id,state from private.privacy_review_requests where owner_id=$1::uuid and request_id=$2::uuid for update',[ownerId,requestId]);
    if(locked?.rows?.length!==1||locked.rows[0].owner_id!==ownerId||locked.rows[0].request_id!==requestId)throw Error('Review request unavailable');
    const existing=await db.query('select event_id,owner_id,request_id,reviewer_id,prior_state,next_state,reason_code from private.privacy_review_events where event_id=$1::uuid',[eventId]);
    const matches=row=>row?.event_id===eventId&&row.owner_id===ownerId&&row.request_id===requestId&&row.reviewer_id===actorId&&row.prior_state===priorState&&row.next_state===nextState&&row.reason_code===reasonCode;
    const receipt={eventId,requestId,reviewState:nextState,accountDeleted:false};
    if(existing?.rows?.length===1){
     if(!matches(existing.rows[0]))throw Error('Review event conflict');
     await check();return {...receipt,outcome:'existing'};
    }
    if(existing?.rows?.length!==0||locked.rows[0].state!==priorState)throw Error('Review state changed');
    await check();
    const changed=await db.query('update private.privacy_review_requests set state=$3 where owner_id=$1::uuid and request_id=$2::uuid and state=$4 returning owner_id,request_id,state',[ownerId,requestId,nextState,priorState]);
    if(changed?.rows?.length!==1||changed.rows[0].owner_id!==ownerId||changed.rows[0].request_id!==requestId||changed.rows[0].state!==nextState)throw Error('Review state update unconfirmed');
    const audit=await db.query('insert into private.privacy_review_events(event_id,owner_id,request_id,reviewer_id,prior_state,next_state,reason_code) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7) returning event_id,owner_id,request_id,reviewer_id,prior_state,next_state,reason_code',[eventId,ownerId,requestId,actorId,priorState,nextState,reasonCode]);
    if(audit?.rows?.length!==1||!matches(audit.rows[0]))throw Error('Audit persistence unconfirmed');
    await check();return {...receipt,outcome:'created'};
   });
   committed=true;return result;
  }finally{await client.release(!committed||isTransactionConnectionPoisoned(client));}
 };
}
