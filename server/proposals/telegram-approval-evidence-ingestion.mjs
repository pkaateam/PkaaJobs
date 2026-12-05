// REVIEW ONLY. Signature-verified server ingestion, not a browser endpoint.
// No signing key, approval issuance, runtime credentials or live grants.
// A separately trusted authority must authenticate the user and verify intent.
import {createPublicKey,verify} from 'node:crypto';
import {guardTelegramApprovalRecordConnection} from './telegram-account-connection-guard.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const status=s=>Object.freeze({status:s});
const scopeKeys=['userId','sessionId','role','operation','operationDigest','challengeId'];
const fields=['issuer','audience',...scopeKeys,'approvalReference','source','approvedAt','expiresAt'];
const audience='pkaajobs.telegram.explicit-approval.v1',source='explicit-operation-confirmation';
const sql='select private.telegram_write_verified_approval($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::text,$9::timestamptz,$10::timestamptz) as recorded';
function signedBytes(v){return Buffer.from(JSON.stringify([audience,v.issuer,v.audience,...scopeKeys.map(k=>v[k]),v.approvalReference,v.source,v.approvedAt,v.expiresAt]),'utf8');}
export function createTelegramApprovalEvidenceIngestion({enabled=false,issuer,publicKey,connect,expectedLogin,verifySession,checkAuthorityActive,now=Date.now}={}){
 let key;
 try{if(typeof publicKey==='string'&&publicKey.length<=4096){key=createPublicKey(publicKey);if(key.asymmetricKeyType!=='ed25519')key=null;}}catch{}
 const ready=enabled===true&&typeof issuer==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(issuer)&&Boolean(key)&&[verifySession,checkAuthorityActive,now].every(f=>typeof f==='function');
 const checkout=guardTelegramApprovalRecordConnection({enabled:ready,connect,expectedLogin});
 return async function ingest(envelope,credential){
  if(!ready)return status('unavailable');
  let client,started=false,commitAttempted=false,closed=false,answer=status('denied');
  try{
   if(!exact(envelope,['evidence','signature'])||!exact(envelope.evidence,fields)||typeof credential!=='string'||credential.length<20||credential.length>8192)return answer;
   const v=Object.freeze({...envelope.evidence}),signature=envelope.signature;
   if(v.issuer!==issuer||v.audience!==audience||v.source!==source||![v.userId,v.sessionId,v.challengeId,v.approvalReference].every(uuid)||
    !['candidate','employer'].includes(v.role)||!['link','unlink','preferences'].includes(v.operation)||
    typeof v.operationDigest!=='string'||!/^[0-9a-f]{64}$/.test(v.operationDigest)||!clock(v.approvedAt)||!clock(v.expiresAt)||
    v.expiresAt<=v.approvedAt||v.expiresAt>v.approvedAt+300000||typeof signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(signature))return answer;
   const sig=Buffer.from(signature,'base64url');
   if(sig.length!==64||sig.toString('base64url')!==signature||!verify(null,signedBytes(v),key,sig))return answer;
   const signed=Object.freeze({evidence:v,signature});
   let last=v.approvedAt;
   const live=()=>{const t=now();if(!clock(t)||t<last||t>=v.expiresAt)return false;last=t;return true;};
   const same=a=>a?.verified===true&&a.active===true&&a.userId===v.userId&&a.sessionId===v.sessionId&&a.role===v.role;
   if(!live()||!same(await verifySession(credential))||!live()||await checkAuthorityActive(signed)!==true||!live())return answer;
   client=await checkout();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:v.userId,session_id:v.sessionId,role:'authenticated',is_anonymous:false}),v.userId,'authenticated']);
   if(!same(await verifySession(credential))||!live())throw Error('Session unavailable');
   const r=await client.query(sql,[v.approvalReference,v.challengeId,v.sessionId,v.role,v.operation,v.operationDigest,v.issuer,signature,new Date(v.approvedAt).toISOString(),new Date(v.expiresAt).toISOString()]);
   if(r?.rows?.length!==1||!exact(r.rows[0],['recorded'])||typeof r.rows[0].recorded!=='boolean')throw Error('Unconfirmed write');
   // Duplicate denial does not indicate that no earlier record exists.
   if(r.rows[0].recorded!==true){
    if((await client.query('rollback'))?.command!=='ROLLBACK')throw Error('Closure unconfirmed');
    started=false;closed=true;return status('denied');
   }
   if(!same(await verifySession(credential))||!live()||await checkAuthorityActive(signed)!==true||!live())throw Error('Evidence unavailable');
   commitAttempted=true;
   if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
   started=false;closed=true;
   if(same(await verifySession(credential))&&live())answer=Object.freeze({status:'recorded',approvalReference:v.approvalReference});
   else answer=status('uncertain');
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'denied');
  }finally{
   if(client){try{await client.release(!closed);}catch{answer=status(commitAttempted?'uncertain':'denied');}}
  }
  return answer;
 };
}
// The independently authenticated authority's revocation feed must also be
// durably applied to the ledger. Status checks alone do not close that race.
// The consumption transaction must enforce live ledger state. No retries.
