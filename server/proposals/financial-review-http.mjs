// Review-only financial decision route. Disabled until trusted evidence is available.
// Never accepts administrator identity, payment status or entitlement from the browser.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createFinancialReviewStore} from './financial-review-store.mjs';
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash=/^[a-f0-9]{64}$/;
const keys=['requestId','recordId','decision','reason','expectedSnapshot','expectedEvidence'];
const decisions=new Set(['acknowledged','investigate','request_evidence']);
async function readRequest(request){
 if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||'')||!request.body)throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,body='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>8192){await reader.cancel();throw Error('Body too large');}body+=decoder.decode(value,{stream:true});}
  body+=decoder.decode();
 }finally{reader.releaseLock();}
 const data=JSON.parse(body);
 if(!data||typeof data!=='object'||Array.isArray(data)||Object.keys(data).length!==keys.length||!keys.every(k=>Object.hasOwn(data,k)))throw Error('Invalid fields');
 if(![data.requestId,data.recordId].every(v=>typeof v==='string'&&uuid.test(v))||!decisions.has(data.decision)||![data.expectedSnapshot,data.expectedEvidence].every(v=>typeof v==='string'&&hash.test(v))||typeof data.reason!=='string'||data.reason.trim().length<10||data.reason.length>1000||/[\u0000-\u001f\u007f-\u009f]/u.test(data.reason))throw Error('Invalid review');
 return Object.fromEntries(keys.map(k=>[k,data[k]]));
}
export function createFinancialReviewHandler({enabled=false,origin,connect,verifyCredential,loadEvidence,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin))throw Error('Trusted origin required');
 const authorize=createAdministratorRequestAuthorizer({connect,verifyCredential,now});
 const store=createFinancialReviewStore({enabled,connect,verifyCredential,loadEvidence,now});
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  const url=new URL(request.url);
  if(url.pathname!=='/business-review/decisions')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorize(token);}catch{return reply(403,{status:'denied'});}
  if(!admission?.allowed)return reply(429,{status:'rate_limited'});
  let input;
  try{input=await readRequest(request);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const event=await store(token,admission.actorId,input);
   return reply(201,{status:'recorded',requestId:event.requestId,decision:event.decision,createdAt:event.createdAt,paymentStatusChanged:false,entitlementGranted:false});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
