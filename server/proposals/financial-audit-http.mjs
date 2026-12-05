// Disabled-by-default financial history endpoint; no payment mutations.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createFinancialAuditDirectory} from './financial-audit-directory.mjs';
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const decisions=new Set(['acknowledged','investigate','request_evidence']);
async function readFilter(request){
 if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||'')||!request.body)throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let bytes=0,body='';
 try{
  while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>4096){await reader.cancel();throw Error('Body too large');}body+=decoder.decode(value,{stream:true});}
  body+=decoder.decode();
 }finally{reader.releaseLock();}
 const filter=JSON.parse(body);
 if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>!['paymentId','decision','cursor','limit'].includes(k)))throw Error('Invalid filter');
 const {paymentId=null,decision=null,cursor=null,limit=25}=filter;
 if(paymentId!==null&&!uuid(paymentId)||decision!==null&&!decisions.has(decision)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid filter');
 if(cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!uuid(cursor.request_id)||!stamp(cursor.created_at)))throw Error('Invalid cursor');
 return {paymentId,decision,cursor,limit};
}
export function createFinancialAuditHandler({enabled=false,origin,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin))throw Error('Trusted origin required');
 const authorize=createAdministratorRequestAuthorizer({connect,verifyCredential,now});
 const list=createFinancialAuditDirectory({enabled,connect,verifyCredential,now});
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  const url=new URL(request.url);
  if(url.pathname!=='/business-review/history')return reply(404,{status:'not_found'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorize(token);}catch{return reply(403,{status:'denied'});}
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let filter;
  try{filter=await readFilter(request);}catch{return reply(400,{status:'invalid_request'});}
  try{return reply(200,{status:'ok',history:await list(token,admission.actorId,filter)});}
  catch{return reply(503,{status:'unavailable'});}
 };
}
