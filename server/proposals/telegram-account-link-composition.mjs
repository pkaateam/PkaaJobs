// PK-TG-INT-001.3: fail-closed composition for explicitly confirmed account linking.
// Trusted host supplies provider verification, durable confirmation consumption and
// the atomic account store. No route, credential issuance or activation is created here.
import {createTelegramAccountAuthContext} from './telegram-account-auth-context.mjs';
import {createTelegramAccountLink} from './telegram-account-link.mjs';
import {validateTelegramInitData} from './telegram-mini-app-auth.mjs';

const denied=()=>Object.freeze({status:'denied'});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function createTelegramAccountLinkComposition({
 enabled=false,
 userBotToken,
 verifyCredential,
 readRoles,
 readSessionEvidence,
 consumeConfirmation,
 store,
 now=()=>Date.now()
}={}) {
 const available=enabled===true&&typeof consumeConfirmation==='function'&&
  typeof store?.linkAtomic==='function'&&typeof store?.unlinkAtomic==='function';
 const verifySession=createTelegramAccountAuthContext({
  enabled:available,
  verifyCredential,
  readRoles,
  readSessionEvidence,
  now
 });
 const link=createTelegramAccountLink({
  enabled:available,
  userBotToken,
  verifySession,
  store,
  now
 });
 return async request=>{
  if(!available)return Object.freeze({status:'unavailable'});
  try {
   if(!request||typeof request!=='object'||Array.isArray(request))return denied();
   const {operation,accessToken,initData,confirmationId}=request;
   const keys=['operation','accessToken','confirmationId',...(operation==='link'?['initData']:[])];
   if(Reflect.ownKeys(request).length!==keys.length||keys.some(k=>!Object.hasOwn(request,k))||
      !['link','unlink'].includes(operation)||!uuid(confirmationId))return denied();
   const actor=await verifySession(accessToken);
   let telegramUserId;
   if(operation==='link') {
    const identity=validateTelegramInitData(initData,{botToken:userBotToken,now:now()});
    if(!identity)return denied();
    telegramUserId=identity.telegramUserId;
   }
   // Must atomically consume a durable, actor-, operation- and Telegram-identity-
   // bound explicit confirmation. A client-supplied boolean is never trusted.
   const consumed=await consumeConfirmation(Object.freeze({
    confirmationId,userId:actor.userId,sessionId:actor.sessionId,role:actor.role,
    operation,...(telegramUserId?{telegramUserId}:{})
   }));
   if(consumed!==true)return denied();
   return await link({operation,accessToken,initData,confirmation:true});
  } catch { return denied(); }
 };
}
