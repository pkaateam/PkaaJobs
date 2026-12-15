// Same-origin, bounded administrator review and receipt endpoints.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createReconciliationReview,validateReconciliationReview} from './vacancy-scheduler-reconciliation-review.mjs';
import {createReconciliationReceipt,validateReconciliationReceipt,projectReconciliationReceipt,reviewFlags} from './vacancy-scheduler-reconciliation-receipt.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'}});
async function read(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024)throw Error('Too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
 return JSON.parse(raw);
}
export function createReconciliationReviewHandler({enabled=false,origin,reviewerId=null,authorizeRequest,review=null,receipt=null}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function'||enabled===true&&!id(reviewerId)||[review,receipt].some(f=>f!==null&&typeof f!=='function'))throw Error('Trusted review API configuration required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  const isReview=url.pathname==='/vacancy-import/scheduler-reconciliation-review',isReceipt=url.pathname==='/vacancy-import/scheduler-reconciliation-receipt';
  if(!isReview&&!isReceipt)return reply(404,{status:'not_found'});
  if(isReview&&!review||isReceipt&&!receipt)return reply(503,{status:'unavailable'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let a;try{a=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(a?.actorId!==reviewerId||typeof a.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!a.allowed)return reply(429,{status:'rate_limited'});
  let input,ref;try{input=await read(request);ref=isReview?validateReconciliationReview(input):validateReconciliationReceipt(input);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const r=await (isReview?review:receipt)(token,a.actorId,input);
   if(!r||Object.keys(ref).some(k=>r[k]!==ref[k])||Object.keys(reviewFlags).some(k=>r[k]!==false))throw Error('Unconfirmed review');
   if(isReview){
    if(r.status!=='review-recorded'||r.admissionHeld!==true||r.workerTerminationVerified!==true)throw Error('Unconfirmed review');
    return reply(200,{...ref,status:'review-recorded',admissionHeld:true,workerTerminationVerified:true,...reviewFlags});
   }
   if(r.historicalOnly!==true||!['review-recorded','not-observed'].includes(r.status)||r.workerTerminationVerified!==(r.status==='review-recorded'))throw Error('Unconfirmed receipt');
   return reply(200,projectReconciliationReceipt(r.status==='not-observed'?null:r,ref));
  }catch{return reply(503,{status:'unavailable'});}
 };
}
export function createIntegratedReconciliationReview({enabled=false,allowReview=false,allowReceipt=false,origin,reviewerId=null,schedulerActorId=null,supervisorId=null,publicKey=null,loadAttestation,connect,verifyCredential,now=Date.now}={}){
 const deps={enabled,reviewerId,connect,verifyCredential,now};
 return createReconciliationReviewHandler({enabled,origin,reviewerId,authorizeRequest:createAdministratorRequestAuthorizer(deps),review:allowReview===true&&enabled===true?createReconciliationReview({...deps,schedulerActorId,supervisorId,publicKey,loadAttestation}):null,receipt:allowReceipt===true&&enabled===true?createReconciliationReceipt(deps):null});
}
