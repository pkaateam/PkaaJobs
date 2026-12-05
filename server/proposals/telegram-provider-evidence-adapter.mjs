// Review-only provider evidence boundary. The injected verifier must authenticate
// a genuine completed provider reauthentication event with a stable event ID.
// No verifier is supplied here. JWT issuance/refresh, browser flags and a
// successful ordinary session check are NOT reauthentication evidence.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hash=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const status=s=>Object.freeze({status:s});
export function createTelegramProviderEvidenceAdapter({enabled=false,verifySession,verifyProviderEvent,recordEvidence,now=Date.now}={}){
 return async request=>{
  if(enabled!==true||[verifySession,verifyProviderEvent,recordEvidence,now].some(f=>typeof f!=='function'))return status('unavailable');
  try{
   // Server-only input: the digest must already be computed from validated
   // operation arguments, not copied from an untrusted browser request.
   const keys=['credential','eventReference','operation','operationDigest'];
   if(!request||typeof request!=='object'||Array.isArray(request)||Reflect.ownKeys(request).length!==keys.length||keys.some(k=>!Object.hasOwn(request,k)))return status('denied');
   const {credential,eventReference,operation,operationDigest}=request;
   if(typeof credential!=='string'||credential.length<20||credential.length>8192||!uuid(eventReference)||!['link','unlink','preferences'].includes(operation)||!hash(operationDigest))return status('denied');
   const actor=await verifySession(credential);
   if(actor?.verified!==true||actor.active!==true||!uuid(actor.userId)||!uuid(actor.sessionId)||!['candidate','employer'].includes(actor.role))return status('denied');
   const scope=Object.freeze({userId:actor.userId,sessionId:actor.sessionId,role:actor.role,operation,operationDigest});
   const event=await verifyProviderEvent(Object.freeze({...scope,eventReference}),credential);
   const stamp=now();
   if(!event||!Object.keys(scope).every(k=>event[k]===scope[k])||event.verified!==true||event.completed!==true||event.revoked!==false||event.source!=='provider-reauthentication'||!uuid(event.eventId)||event.eventReference!==eventReference||!Number.isSafeInteger(stamp)||!Number.isSafeInteger(event.reauthenticatedAt)||event.reauthenticatedAt<0||event.reauthenticatedAt>stamp||stamp-event.reauthenticatedAt>=300000)return status('denied');
   const evidence=Object.freeze({...scope,eventId:event.eventId,reauthenticatedAt:event.reauthenticatedAt});
   const current=await verifySession(credential);
   const finish=now();
   if(current?.verified!==true||current.active!==true||current.userId!==scope.userId||current.sessionId!==scope.sessionId||current.role!==scope.role||!Number.isSafeInteger(finish)||finish<stamp||finish-evidence.reauthenticatedAt>=300000)return status('denied');
   // Writer must independently verify live session and enforce global event
   // uniqueness. Only a confirmed committed write is a success.
   const receipt=await recordEvidence(evidence,credential);
   if(receipt?.status!=='recorded'||receipt.eventId!==evidence.eventId)return status('denied');
   const end=now();
   if(!Number.isSafeInteger(end)||end<finish||end-evidence.reauthenticatedAt>=300000)return status('denied');
   return status('recorded');
  }catch{return status('denied');}
 };
}
// No raw provider token, password or user record is persisted or returned.
// A real provider-specific verifier and durable writer are mandatory gates.
