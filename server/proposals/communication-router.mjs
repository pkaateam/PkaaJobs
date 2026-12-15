// Review-only composition of communication services. No hosted registration.
// Every route requires both the global gate and an explicit route feature.
// Database callbacks must independently verify live session/role and scope;
// this router does not confer DB privileges or serialize concurrent operations.
import {createApplicationThreadHandler} from './application-thread-http.mjs';
import {createApplicationMessageSubmitHandler} from './application-message-submit-http.mjs';
import {createApplicationInboxHandler} from './application-inbox-http.mjs';
import {createApplicationSafetyHandler} from './application-safety-http.mjs';
import {createApplicationModerationHandler} from './application-moderation-http.mjs';
import {createApplicationReceiptHandler} from './application-receipt-http.mjs';
const routes=new Map([
 ['/communication/application-thread','thread'],
 ['/communication/application-messages','submit'],
 ['/communication/application-inbox','inbox'],
 ['/communication/application-read','read'],
 ['/communication/application-safety','safety'],
 ['/communication/application-receipt','receipt'],
 ['/communication-admin/reports','moderationList'],
 ['/communication-admin/evidence','moderationEvidence'],
 ['/communication-admin/decisions','moderationResolve'],
 ['/communication-admin/audit','moderationAudit']
]);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
const denied=async()=>{throw Error('Inactive communication adapter');};
export function createCommunicationRouter({enabled=false,features={},origin,verifySession,admit,readPage,submit,readInbox,markRead,applySafety,lookupReceipt,list,evidence,resolve,audit}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!features||typeof features!=='object'||Array.isArray(features))throw Error('Trusted communication configuration required');
 const dependencies={thread:readPage,submit,inbox:readInbox,read:markRead,safety:applySafety,receipt:lookupReceipt,moderationList:list,moderationEvidence:evidence,moderationResolve:resolve,moderationAudit:audit};
 if(Object.keys(features).some(k=>!Object.hasOwn(dependencies,k)||typeof features[k]!=='boolean'))throw Error('Unknown communication feature');
 const active=new Set(Object.keys(dependencies).filter(k=>enabled===true&&Object.hasOwn(features,k)&&features[k]===true));
 if(active.size&&[verifySession,admit].some(f=>typeof f!=='function'))throw Error('Trusted session and admission required');
 for(const k of active)if(typeof dependencies[k]!=='function')throw Error('Missing communication adapter');
 const select=k=>active.has(k)?dependencies[k]:denied;
 return async request=>{
  const url=new URL(request.url),feature=routes.get(url.pathname);
  if(!feature)return reply(404,{status:'not_found'});
  if(!active.has(feature))return reply(503,{status:'unavailable'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  // Bind admission to the exact HTTP credential; downstream handlers validate it.
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  const base={enabled:true,origin,verifySession,admit:scope=>credential&&credential.length<=16384?admit({...scope,credential}):false};
  if(feature==='thread')return createApplicationThreadHandler({...base,readPage:select('thread')})(request);
  if(feature==='submit')return createApplicationMessageSubmitHandler({...base,submit:select('submit')})(request);
  if(feature==='inbox'||feature==='read')return createApplicationInboxHandler({...base,readInbox:select('inbox'),markRead:select('read')})(request);
  if(feature==='receipt')return createApplicationReceiptHandler({...base,lookupReceipt:select('receipt')})(request);
  if(feature==='safety')return createApplicationSafetyHandler({...base,applySafety:select('safety')})(request);
  return createApplicationModerationHandler({...base,list:select('moderationList'),evidence:select('moderationEvidence'),resolve:select('moderationResolve'),audit:select('moderationAudit')})(request);
 };
}
