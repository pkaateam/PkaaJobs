// B03-F: unregistered, default-disabled HTTP review composition.
// Admission must be a trusted credential-bound quota consumer; no local fallback.
// A true result is admission only, not authorization. The separate reservation
// transaction re-verifies provider, live session, role and consent before commit.
import {createVerifiedCandidateAdmission,createVerifiedCandidateReservation,createCandidateAdmissionTransaction,createCandidateReservationTransaction} from './verified-candidate-consent.mjs';
const path='/review/candidate-alert-reservation';
const limit=1024;
const reply=(status,outcome)=>new Response(JSON.stringify({status:outcome,deliveryAuthorized:false}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ws='[ \\t\\r\\n]*';
const entry='"(?:alertId|jobId|revision)"'+ws+':'+ws+'"'+uuid+'"';
const grammar=new RegExp('^'+ws+'\\{'+ws+entry+ws+','+ws+entry+ws+','+ws+entry+ws+'\\}'+ws+'$');
const exact=(o,keys)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
async function parse(request){
 const declared=request.headers.get('content-length');
 if(declared!==null&&(!/^\d{1,10}$/.test(declared)||Number(declared)>limit))throw Error('size');
 const reader=request.body?.getReader();
 if(!reader)throw Error('body');
 const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
 let size=0,raw='',timer,onAbort;
 // Bound elapsed parsing time as well as bytes. A stalled or cancelled
 // request cannot reach credential verification or durable admission.
 const deadline=performance.now()+5000;
 const check=()=>{if(request.signal.aborted||performance.now()>=deadline)throw Error('body');};
 try{
  check();
  const stop=new Promise((_,reject)=>{
   onAbort=()=>reject(Error('body'));
   request.signal.addEventListener('abort',onAbort,{once:true});
   timer=setTimeout(onAbort,5000);
  });
  while(true){
   check();
   const {done,value}=await Promise.race([reader.read(),stop]);
   check();if(done)break;
   // Empty chunks cannot consume the byte budget; reject them to bound
   // the number of reads and avoid a synchronous-producer starvation loop.
   if(value.byteLength===0)throw Error('body');
   size+=value.byteLength;if(size>limit)throw Error('size');
   raw+=decoder.decode(value,{stream:true});
  }
  raw+=decoder.decode();
 }catch(error){
  // A hostile or broken upstream cancel callback may never settle.
  // Do not await it, and do not leak its rejection.
  try{void reader.cancel().catch(()=>{});}catch{}
  throw error;
 }finally{
  if(timer!==undefined)clearTimeout(timer);
  if(onAbort)request.signal.removeEventListener('abort',onAbort);
  reader.releaseLock();
 }
 if(declared!==null&&size!==Number(declared))throw Error('body');
 // Restrict to the three canonical UUID string members, in any order.
 // Exactly three members plus exact unique keys rejects duplicate JSON keys,
 // escaped names, extra fields, arrays and caller-supplied authority.
 if(!grammar.test(raw))throw Error('body');
 const input=JSON.parse(raw);
 if(!exact(input,['alertId','jobId','revision']))throw Error('body');
 return Object.freeze({action:'reserve',alertId:input.alertId,jobId:input.jobId,revision:input.revision});
}
export function createCandidateReservationReviewHandler({enabled=false,origin,admit,execute}={}){
 let configured=false;
 try{const url=new URL(origin);configured=url.protocol==='https:'&&url.origin===origin&&typeof admit==='function'&&typeof execute==='function';}catch{}
 return async request=>{
  if(enabled!==true||!configured)return reply(503,'unavailable');
  if(!(request instanceof Request))return reply(400,'invalid_request');
  if(request.method!=='POST')return reply(405,'method_not_allowed');
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,'denied');
  if(url.pathname!==path)return reply(404,'not_found');
  if(url.search||url.hash||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||'')||request.headers.has('content-encoding'))return reply(400,'invalid_request');
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,'unauthorized');
  let operation;
  try{operation=await parse(request);}catch(e){return reply(e.message==='size'?413:400,'invalid_request');}
  if(request.signal.aborted)return reply(400,'invalid_request');
  let attempted=false;
  try{
   const allowed=await admit(token);
   // Admission may already have committed. Never refund or retry it.
   // An aborted request cannot start a new reservation transaction.
   if(request.signal.aborted)return reply(503,'unavailable');
   if(allowed===false)return reply(429,'rate_limited');
   if(allowed!==true)return reply(503,'unavailable');
   attempted=true;
   const result=await execute(token,operation);
   if(!exact(result,['status','deliveryAuthorized'])||!['reserved_for_review','not_reserved'].includes(result.status)||result.deliveryAuthorized!==false)throw Error('result');
   return reply(200,result.status);
  }catch{return reply(503,attempted?'outcome_unconfirmed':'unavailable');}
 };
}


// B03-H: production-shaped review composition, never registered. Both
// operations receive the exact same credential, but commit independently.
// Only confirmed durable admission may reach the reservation transaction.
// Do not refund/retry quota if the later reservation outcome is uncertain.
export function createDurableCandidateReservationReview({enabled=false,origin,connect,auth,issuer,now=Date.now}={}){
 if(enabled!==true)return createCandidateReservationReviewHandler();
 const options={enabled:true,connect,auth,issuer,now};
 const admission=createVerifiedCandidateAdmission(options),reservation=createVerifiedCandidateReservation(options);
 return createCandidateReservationReviewHandler({enabled:true,origin,admit:admission.admit,execute:reservation.execute});
}
// Trusted server-only composition for isolated runtime verification. No
// caller-selectable admission callback or local quota fallback.
export function createDurableCandidateReservationReviewTransaction({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 if(enabled!==true)return createCandidateReservationReviewHandler();
 const options={enabled:true,connect,verifyCredential,now};
 const admission=createCandidateAdmissionTransaction(options),reservation=createCandidateReservationTransaction(options);
 return createCandidateReservationReviewHandler({enabled:true,origin,admit:admission.admit,execute:reservation.execute});
}
