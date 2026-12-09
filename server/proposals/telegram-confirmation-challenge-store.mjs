// Review-only PostgreSQL adapter. No runtime grants, credentials or routes.
// Requires independently verified sessions and approvals at the server boundary.
import {guardTelegramConfirmationChallengeConnection} from './telegram-account-connection-guard.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const status=s=>Object.freeze({status:s});
const shared=['userId','sessionId','role','operation','operationDigest','challengeId'];
const statements={
 prepareAttempt:'select private.telegram_prepare_account_attempt($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::timestamptz,$8::timestamptz) as receipt',
 prepare:'select private.telegram_prepare_account_confirmation($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::timestamptz,$7::timestamptz) as receipt',
 confirm:'select private.telegram_consume_account_confirmation($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::uuid,$7::timestamptz) as receipt'
};
export function createTelegramConfirmationChallengeStore({enabled=false,connect,expectedLogin,verifySession,now=Date.now}={}){
 const checkout=guardTelegramConfirmationChallengeConnection({enabled,connect,expectedLogin});
 async function run(kind,input,credential){
  if(enabled!==true||typeof verifySession!=='function'||typeof now!=='function')return status('unavailable');
  let client,started=false,commitAttempted=false,committed=false,answer=status('denied');
  try{
   const attempt=kind==='prepareAttempt',prepare=attempt||kind==='prepare',keys=[...shared,...(attempt?['attemptId']:[]),...(prepare?['issuedAt','expiresAt']:['approvalReference','approvedAt'])];
   if(!input||typeof input!=='object'||Array.isArray(input)||Reflect.ownKeys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k)))return answer;
   const v=Object.freeze({...input});
   if(typeof credential!=='string'||credential.length<20||credential.length>8192||
    ![v.userId,v.sessionId,v.challengeId].every(uuid)||(attempt&&(!uuid(v.attemptId)||v.attemptId===v.challengeId))||!['candidate','employer'].includes(v.role)||
    !['link','unlink','preferences'].includes(v.operation)||typeof v.operationDigest!=='string'||!/^[0-9a-f]{64}$/.test(v.operationDigest))return answer;
   const began=prepare?v.issuedAt:v.approvedAt;
   const cap=prepare?v.expiresAt:v.approvedAt+300000;
   if(!clock(began)||!clock(cap)||cap<=began||cap>began+300000||(!prepare&&!uuid(v.approvalReference)))return answer;
   let last=began;
   const live=()=>{const t=now();if(!clock(t)||t<last||t>=cap)return false;last=t;return true;};
   const same=a=>a?.verified===true&&a.active===true&&a.userId===v.userId&&a.sessionId===v.sessionId&&a.role===v.role;
   if(!live()||!same(await verifySession(credential))||!live())return answer;
   const params=[...(attempt?[v.attemptId]:[]),v.challengeId,v.sessionId,v.role,v.operation,v.operationDigest,...(prepare?[new Date(began).toISOString(),new Date(cap).toISOString()]:[v.approvalReference,new Date(began).toISOString()])];
   client=await checkout();
   // A lost BEGIN acknowledgment is handled by discarding the connection.
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:v.userId,session_id:v.sessionId,role:'authenticated',is_anonymous:false}),v.userId,'authenticated']);
   if(!same(await verifySession(credential))||!live())throw Error('Session unavailable');
   const r=await client.query(statements[kind],params),receipt=r?.rows?.[0]?.receipt;
   if(r?.rows?.length!==1||!receipt||typeof receipt!=='object'||Array.isArray(receipt))throw Error('Challenge transaction unconfirmed');
   if(receipt.status==='denied'&&Reflect.ownKeys(receipt).length===1)answer=status('denied');
   else{
    if(receipt.status!==(prepare?'created':'confirmed')||receipt.challengeId!==v.challengeId||
     (attempt&&(receipt.attemptId!==v.attemptId||Reflect.ownKeys(receipt).length!==4||!['status','attemptId','challengeId','expiresAt'].every(k=>Object.hasOwn(receipt,k))))||
     (!prepare&&receipt.confirmationId!==v.challengeId)||!live()||!clock(receipt.expiresAt)||receipt.expiresAt<=last||receipt.expiresAt>cap)throw Error('Invalid challenge receipt');
    answer=Object.freeze({status:receipt.status,challengeId:v.challengeId,...(attempt?{attemptId:v.attemptId}:{}),...(prepare?{}:{confirmationId:v.challengeId}),expiresAt:receipt.expiresAt});
   }
   if(!same(await verifySession(credential))||!live()||(answer.expiresAt!==undefined&&last>=answer.expiresAt))throw Error('Session unavailable');
   commitAttempted=true;
   if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
   committed=true;started=false;
   if(!live()||(answer.expiresAt!==undefined&&last>=answer.expiresAt))answer=status(attempt?'uncertain':'denied');
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'denied');
  }finally{
   if(client){try{await client.release(!committed);}catch{answer=status(commitAttempted?'uncertain':'denied');}}
  }
  return answer;
 }
 return Object.freeze({createAtomic:(v,c)=>run('prepare',v,c),createAttemptAtomic:(v,c)=>run('prepareAttempt',v,c),confirmAtomic:(v,c)=>run('confirm',v,c)});
}
// The database owns challenge expiration and atomic approval consumption.
// No automatic retries and no raw credentials in SQL or return values.
