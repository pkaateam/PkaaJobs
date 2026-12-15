// Review-only transaction adapter. No pool, grants or runtime registration.
// The dedicated account caller may eventually execute only proof-bound wrappers.
// Provider verification and Telegram signed identity validation are mandatory.
import {guardTelegramAccountConnection} from './telegram-account-connection-guard.mjs';
import {telegramOperationDigest} from './telegram-operation-digest.mjs';
import {validateTelegramInitData} from './telegram-mini-app-auth.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const status=s=>Object.freeze({status:s});
const statements={
 link:'select private.telegram_execute_foundation_link($1::uuid,$2::uuid,$3::text,$4::bigint,$5::text,$6::bigint) as accepted',
 unlink:'select private.telegram_execute_foundation_unlink($1::uuid,$2::uuid,$3::text) as accepted',
 preferences:'select private.telegram_execute_foundation_preferences($1::uuid,$2::uuid,$3::text,$4::boolean,$5::text) as accepted'
};
export function createTelegramAccountTransactionStore({enabled=false,connect,expectedLogin,verifySession,userBotToken,now=Date.now}={}){
 const checkout=guardTelegramAccountConnection({enabled,connect,expectedLogin});
 return async request=>{
  if(enabled!==true||typeof verifySession!=='function'||typeof now!=='function')return status('unavailable');
  let client,started=false,commitAttempted=false,committed=false,answer=status('denied');
  try{
   if(!request||typeof request!=='object'||Array.isArray(request))return answer;
   const {credential,proofId,operation}=request;
   if(typeof credential!=='string'||credential.length<20||credential.length>8192||!uuid(proofId)||!Object.hasOwn(statements,operation))return answer;
   const keys=['credential','proofId','operation',...(operation==='link'?['initData']:operation==='preferences'?['enabled','locale']:[])];
   if(Reflect.ownKeys(request).length!==keys.length||keys.some(k=>!Object.hasOwn(request,k)))return answer;
   // Snapshot the operation inputs before any asynchronous dependency runs.
   const operationInput=Object.freeze(operation==='link'?{initData:request.initData}:operation==='preferences'?{enabled:request.enabled,locale:request.locale}:{});
   const valid=a=>a?.verified===true&&a.active===true&&uuid(a.userId)&&uuid(a.sessionId)&&['candidate','employer'].includes(a.role);
   const initial=await verifySession(credential);
   if(!valid(initial))return answer;
   const scope=Object.freeze({userId:initial.userId,sessionId:initial.sessionId,role:initial.role,operation});
   const same=a=>valid(a)&&a.userId===scope.userId&&a.sessionId===scope.sessionId&&a.role===scope.role;
   let actual={...scope},params=[proofId,scope.sessionId,scope.role];
   if(operation==='link'){
    const identity=validateTelegramInitData(operationInput.initData,{botToken:userBotToken,now:now()});
    if(!identity)return answer;
    actual={...actual,telegramUserId:identity.telegramUserId,replayKey:identity.replayKey,authDate:identity.authDate};
    params.push(identity.telegramUserId,identity.replayKey,identity.authDate);
   }else if(operation==='preferences'){
    actual={...actual,enabled:operationInput.enabled,locale:operationInput.locale};
    params.push(actual.enabled,actual.locale);
   }
   // Strict typed input validation only. SQL recomputes the digest itself.
   telegramOperationDigest(actual);
   client=await checkout();
   await client.query('begin');started=true;
   await client.query('set transaction isolation level read committed');
   await client.query("set local statement_timeout = '5s'");
   await client.query("set local lock_timeout = '3s'");
   await client.query("select set_config('request.jwt.claims',$1,true),set_config('request.jwt.claim.sub',$2,true),set_config('request.jwt.claim.role',$3,true)",[JSON.stringify({sub:scope.userId,session_id:scope.sessionId,role:'authenticated',is_anonymous:false}),scope.userId,'authenticated']);
   if(!same(await verifySession(credential)))throw Error('Session changed');
   const result=await client.query(statements[operation],params);
   const accepted=result?.rows?.[0]?.accepted;
   if(result?.rows?.length!==1||typeof accepted!=='boolean')throw Error('Invalid mutation result');
   if(!same(await verifySession(credential)))throw Error('Session changed');
   // Business denial can deliberately consume a valid proof; commit it too.
   // A lost COMMIT acknowledgment must never cause automatic resubmission.
   commitAttempted=true;
   if((await client.query('commit'))?.command!=='COMMIT')throw Error('Commit unconfirmed');
   committed=true;started=false;
   answer=status(accepted?({link:'linked',unlink:'unlinked',preferences:'updated'}[operation]):'denied');
  }catch{
   if(started){try{await client.query('rollback');}catch{}}
   answer=status(commitAttempted?'uncertain':'denied');
  }finally{
   if(client){try{await client.release(!committed);}catch{answer=status(commitAttempted?'uncertain':'denied');}}
  }
  return answer;
 };
}
// No automatic retries, raw SQL input, raw legacy mutation calls, proof issuance
// grants, or production activation. A separate issuer capability is required.
