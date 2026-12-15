// Founder-only incident intelligence report; no incident mutation or delivery.
import {createFounderSecurityIncidentReader} from './founder-security-incident-db.mjs';
import {deriveFounderSecurityIncidentInsights} from './founder-security-incident-intelligence.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'}});
export function createFounderSecurityIncidentHandler({enabled=false,origin,founderId,authorizeRequest,incidentConnect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||typeof authorizeRequest!=='function')throw Error('Trusted incident reporting configuration required');
 const read=createFounderSecurityIncidentReader({enabled,founderId,connect:incidentConnect,verifyCredential,now});
 return async request=>{
  const url=new URL(request.url);
  if(url.pathname!=='/business-admin/security-incidents-summary')return reply(404,{status:'not_found'});
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash||request.body!==null)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(admission?.actorId!==founderId||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  try{return reply(200,{status:'ok',report:deriveFounderSecurityIncidentInsights(await read(token),{now})});}catch{return reply(503,{status:'unavailable'});}
 };
}
