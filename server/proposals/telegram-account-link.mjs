// Inactive proposal. No login, role assignment, session issuance or live database access.
import {validateTelegramInitData} from './telegram-mini-app-auth.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const denied=()=>({status:'denied'});
export function createTelegramAccountLink({enabled=false,userBotToken,verifySession,store,now=()=>Date.now()}={}){
 return async ({operation,accessToken,initData,confirmation}={})=>{
  if(enabled!==true||typeof verifySession!=='function'||!store||typeof store.linkAtomic!=='function'||typeof store.unlinkAtomic!=='function')return {status:'unavailable'};
  if(!['link','unlink'].includes(operation)||confirmation!==true||typeof accessToken!=='string'||accessToken.length<20||accessToken.length>8192)return denied();
  try{
   const stamp=now();if(!Number.isFinite(stamp))return denied();
   // Trusted server verifier must check current session, role and recent reauthentication.
   const actor=await verifySession(accessToken);
   if(!actor||actor.verified!==true||actor.active!==true||actor.reauthenticated!==true||!uuid.test(actor.userId||'')||!uuid.test(actor.sessionId||'')||!['candidate','employer'].includes(actor.role))return denied();
   if(operation==='unlink'){
    const result=await store.unlinkAtomic({userId:actor.userId,sessionId:actor.sessionId});
    return result==='unlinked'?{status:'unlinked'}:denied();
   }
   // Credential resolution can take time; never authorize a Mini App proof
   // using only the timestamp captured before the asynchronous check.
   const checkedAt=now();
   if(!Number.isFinite(checkedAt)||checkedAt<stamp)return denied();
   const identity=validateTelegramInitData(initData,{botToken:userBotToken,now:checkedAt});
   if(!identity)return denied();
   // The store must recheck session/role and consume replay key in the same transaction
   // as a unique account association; never overwrite another person's link.
   const result=await store.linkAtomic({userId:actor.userId,sessionId:actor.sessionId,telegramUserId:identity.telegramUserId,replayKey:identity.replayKey,authDate:identity.authDate});
   return result==='linked'?{status:'linked'}:denied();
  }catch{return denied();}
 };
}
