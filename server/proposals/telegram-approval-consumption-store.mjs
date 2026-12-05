// REVIEW ONLY. Dedicated evidence-bound consumption, never legacy confirmation.
// No runtime grants, live credentials, account mutation or proof issuance.
import {guardTelegramApprovalConsumeConnection} from './telegram-account-connection-guard.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const status=s=>Object.freeze({status:s});
const scopeKeys=['userId','sessionId','role','operation','operationDigest','challengeId','approvalReference'];
const sql='select private.telegram_consume_verified_approval($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::uuid,$7::timestamptz) as receipt';
export function createTelegramApprovalConsumptionStore({enabled=false,connect,expectedLogin,verifySession,verifyApproval,now=Date.now}={}){
 const ready=enabled===true&&[verifySession,verifyApproval,now].every(f=>typeof f==='function');
 const checkout=guardTelegramApprovalConsumeConnection({enabled:ready,connect,expectedLogin});
 async function confirmAtomic(input,credential){
  if(!ready)return status('unavailable');
  let client,started=false,commitAttempted=false,closed=false,answer=status('denied');
  try{
   if(!exact(input,[...scopeKeys,'approvedAt'])||typeof credential!=='string'||credential.length<20||credential.length>8192)return answer;
   const v=Object.freeze({...input});
   if(![v.userId,v.sessionId,v.challengeId,v.approvalReference].every(uuid)||!['candidate','employer'].includes(v.role)||
    !['link','unlink','preferences'].includes(v.operation)||typeof v.operationDigest!=='string'||!/^[0-9a-f]{64}$/.test(v.operationDigest)||
    !clock(v.approvedAt)||!clock(v.approvedAt+300000))return answer;
   let last=v.approvedAt;const cap=v.approvedAt+300000;
   const live=()=>{const t=now();if(!clock(t)||t<last||t>=cap)return false;last=t;return true;};
   const same=a=>a?.verified===true&&a.active===true&&a.userId===v.userId&&a.sessionId===v.sessionId&&a.role===v.role;
   const scope=Object.freeze(Object.fromEntries(scopeKeys.map(k=>[k,v[k]])));
   if(!live()||!same(await verifySession(credential))||!live())return answer;
   // Independently reverify signed evidence before acquiring a transaction
   // lock. Do not invoke a separate locking reader while holding that lock.
   const raw=await verifyApproval(scope,credential),a=raw&&Object.freeze({...raw});
   if(!exact(a,[...scopeKeys,'verified','approved','revoked','source','approvedAt'])||
    !scopeKeys.every(k=>a[k]===v[k])||a.verified!==true||a.approved!==true||a.revoked!==false||
    a.source!=='explicit-operation-confirmation'||a.approvedAt!==v.approvedAt||!live())return answer;
   client=await checkout();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:v.userId,session_id:v.sessionId,role:'authenticated',is_anonymous:false}),v.userId,'authenticated']);
   if(!same(await verifySession(credential))||!live())throw Error('Session unavailable');
   // Only the evidence-bound routine may consume; it locks and checks the
   // exact ledger entry, including its signed expiry and revocation state.
   const r=await client.query(sql,[v.challengeId,v.sessionId,v.role,v.operation,v.operationDigest,v.approvalReference,new Date(v.approvedAt).toISOString()]);
   if(r?.rows?.length!==1||!exact(r.rows[0],['receipt']))throw Error('Unconfirmed transaction');
   const receipt=r.rows[0].receipt;
   if(exact(receipt,['status'])&&receipt.status==='denied'){
    if((await client.query('rollback'))?.command!=='ROLLBACK')throw Error('Closure unconfirmed');
    started=false;closed=true;
   }else{
    if(!exact(receipt,['status','challengeId','confirmationId','expiresAt'])||receipt.status!=='confirmed'||
     receipt.challengeId!==v.challengeId||receipt.confirmationId!==v.challengeId||!clock(receipt.expiresAt)||
     !live()||receipt.expiresAt<=last||receipt.expiresAt>cap)throw Error('Invalid receipt');
    const accepted=Object.freeze({status:'confirmed',challengeId:v.challengeId,confirmationId:v.challengeId,expiresAt:receipt.expiresAt});
    if(!same(await verifySession(credential))||!live()||last>=accepted.expiresAt)throw Error('Session unavailable');
    commitAttempted=true;
    if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
    started=false;closed=true;
    answer=same(await verifySession(credential))&&live()&&last<accepted.expiresAt?accepted:status('uncertain');
   }
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'denied');
  }finally{
   if(client){try{await client.release(!closed);}catch{answer=status(commitAttempted?'uncertain':'denied');}}
  }
  return answer;
 }
 return Object.freeze({confirmAtomic});
}
// Never retry or substitute legacy confirmation. Dedicated runtime grants,
// trusted authority revocation integration and real-session CI remain gates.
