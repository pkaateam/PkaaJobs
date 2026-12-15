// REVIEW ONLY. Trusted server-only persistence; no grants or live credentials.
// The caller must first independently establish genuine provider provenance.
import {guardTelegramProviderEvidenceConnection} from './telegram-account-connection-guard.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const clock=t=>Number.isSafeInteger(t)&&t>=0&&t<=8640000000000000;
const status=s=>Object.freeze({status:s});
const keys=['userId','sessionId','role','operation','operationDigest','eventId','reauthenticatedAt'];
export function createTelegramProviderEvidenceStore({enabled=false,connect,expectedLogin,verifySession,now=Date.now}={}){
 const checkout=guardTelegramProviderEvidenceConnection({enabled,connect,expectedLogin});
 return async function recordEvidence(input,credential){
  if(enabled!==true||typeof verifySession!=='function'||typeof now!=='function')return status('unavailable');
  let client,started=false,commitAttempted=false,committed=false,answer=status('denied');
  try{
   if(!input||typeof input!=='object'||Array.isArray(input)||Reflect.ownKeys(input).length!==keys.length||keys.some(k=>!Object.hasOwn(input,k)))return answer;
   const v=Object.freeze({...input});
   if(typeof credential!=='string'||credential.length<20||credential.length>8192||
    ![v.userId,v.sessionId,v.eventId].every(uuid)||!['candidate','employer'].includes(v.role)||
    !['link','unlink','preferences'].includes(v.operation)||typeof v.operationDigest!=='string'||!/^[0-9a-f]{64}$/.test(v.operationDigest)||
    !clock(v.reauthenticatedAt)||!clock(v.reauthenticatedAt+300000))return answer;
   let last=v.reauthenticatedAt;
   const live=()=>{const t=now();if(!clock(t)||t<last||t>=v.reauthenticatedAt+300000)return false;last=t;return true;};
   const same=a=>a?.verified===true&&a.active===true&&a.userId===v.userId&&a.sessionId===v.sessionId&&a.role===v.role;
   if(!live()||!same(await verifySession(credential))||!live())return answer;
   client=await checkout();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:v.userId,session_id:v.sessionId,role:'authenticated',is_anonymous:false}),v.userId,'authenticated']);
   if(!same(await verifySession(credential))||!live())throw Error('Session unavailable');
   const r=await client.query('select private.telegram_write_provider_evidence($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::timestamptz) as recorded',[v.eventId,v.sessionId,v.role,v.operation,v.operationDigest,new Date(v.reauthenticatedAt).toISOString()]);
   const recorded=r?.rows?.[0]?.recorded;
   if(r?.rows?.length!==1||typeof recorded!=='boolean')throw Error('Unconfirmed provider evidence write');
   if(recorded)answer=Object.freeze({status:'recorded',eventId:v.eventId});
   if(!same(await verifySession(credential))||!live())throw Error('Session unavailable');
   commitAttempted=true;
   if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
   committed=true;started=false;
   if(!live())answer=status('denied');
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'denied');
  }finally{
   if(client){try{await client.release(!committed);}catch{answer=status(commitAttempted?'uncertain':'denied');}}
  }
  return answer;
 };
}
// No retries, raw credentials in SQL or caller-selected routine names.
// Stable provider identity, real verifier and runtime role acceptance remain gates.
