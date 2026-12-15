// Review-only. A separate dedicated issuer caller is required; no grants,
// connection credentials, evidence writer or runtime activation are provided.
import {guardTelegramProofIssuerConnection} from './telegram-account-connection-guard.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const status=s=>Object.freeze({status:s});
const fields=['userId','sessionId','role','operation','operationDigest','proofId','confirmationId','eventId','reauthenticatedAt','issuedAt','expiresAt'];
export function createTelegramProofIssuanceStore({enabled=false,connect,expectedLogin,verifySession,now=Date.now}={}){
 const checkout=guardTelegramProofIssuerConnection({enabled,connect,expectedLogin});
 async function issueAtomic(input,credential){
  if(enabled!==true||typeof verifySession!=='function'||typeof now!=='function')return status('unavailable');
  let client,started=false,commitAttempted=false,committed=false,answer=status('denied');
  try{
   if(!input||typeof input!=='object'||Array.isArray(input)||Reflect.ownKeys(input).length!==fields.length||fields.some(k=>!Object.hasOwn(input,k)))return answer;
   const v=Object.freeze({...input});
   if(typeof credential!=='string'||credential.length<20||credential.length>8192||
    ![v.userId,v.sessionId,v.proofId,v.confirmationId,v.eventId].every(uuid)||
    !['candidate','employer'].includes(v.role)||!['link','unlink','preferences'].includes(v.operation)||
    typeof v.operationDigest!=='string'||!/^[0-9a-f]{64}$/.test(v.operationDigest)||
    ![v.reauthenticatedAt,v.issuedAt,v.expiresAt].every(Number.isSafeInteger)||
    v.reauthenticatedAt<0||v.issuedAt<v.reauthenticatedAt||v.expiresAt!==v.reauthenticatedAt+300000||v.issuedAt>=v.expiresAt)return answer;
   const live=()=>{const t=now();return Number.isSafeInteger(t)&&t>=v.issuedAt&&t<v.expiresAt;};
   const same=a=>a?.verified===true&&a.active===true&&a.userId===v.userId&&a.sessionId===v.sessionId&&a.role===v.role;
   if(!live()||!same(await verifySession(credential)))return answer;
   client=await checkout();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:v.userId,session_id:v.sessionId,role:'authenticated',is_anonymous:false}),v.userId,'authenticated']);
   if(!same(await verifySession(credential))||!live())throw Error('Session unavailable');
   const r=await client.query('select private.telegram_issue_reauthentication_proof($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::uuid,$7::uuid) as receipt',[v.proofId,v.sessionId,v.role,v.operation,v.operationDigest,v.eventId,v.confirmationId]);
   const receipt=r?.rows?.[0]?.receipt;
   if(r?.rows?.length!==1||!receipt||typeof receipt!=='object'||Array.isArray(receipt))throw Error('Issuance unconfirmed');
   if(receipt.status==='denied'&&Object.keys(receipt).length===1)answer=status('denied');
   else{
    const observed=now();
    if(receipt.status!=='issued'||receipt.proofId!==v.proofId||!Number.isSafeInteger(observed)||observed<v.issuedAt||
     !Number.isSafeInteger(receipt.expiresAt)||receipt.expiresAt<=observed||receipt.expiresAt>v.expiresAt)throw Error('Issuance unconfirmed');
    answer=Object.freeze({status:'issued',proofId:v.proofId,expiresAt:receipt.expiresAt});
   }
   if(!same(await verifySession(credential))||!live()||(answer.status==='issued'&&now()>=answer.expiresAt))throw Error('Session unavailable');
   commitAttempted=true;
   if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
   committed=true;started=false;
   if(answer.status==='issued'&&(!live()||now()>=answer.expiresAt))answer=status('denied');
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'denied');
  }finally{
   if(client){try{await client.release(!committed);}catch{answer=status(commitAttempted?'uncertain':'denied');}}
  }
  return answer;
 }
 return Object.freeze({issueAtomic});
}
// No retries. Credentials are independently verified and never passed as SQL
// arguments. The database independently locks and consumes the durable evidence.
