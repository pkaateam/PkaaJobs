// Review-only, disabled-by-default sponsorship status reporting endpoint.
// Read-only POST permits strict browser Origin verification. No payment mutations. Trusted adapters must authorize the credential and read
// an exact, complete snapshot under a fresh administrator authorization check.
import {summarizeSponsorshipRecords,summarizeSponsorshipPeriods} from './sponsorship-reporting.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization'}});
export function createSponsorshipReportHandler({enabled=false,origin,authorizeRequest,readSnapshot,granularity=null}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function'||typeof readSnapshot!=='function'||granularity!==null&&!['day','month','year'].includes(granularity))throw Error('Trusted sponsorship reporting configuration required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(new URL(request.url).origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(new URL(request.url).search||request.body!==null)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(typeof admission?.actorId!=='string'||!uuid.test(admission.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  try{
   // The reader must bind actor to token, recheck current role and session,
   // and return only id, status, currency and exact decimal amount strings.
   const snapshot=await readSnapshot(token,admission.actorId,granularity);
   if(!snapshot||snapshot.actorId!==admission.actorId||snapshot.complete!==true)throw Error('Unconfirmed snapshot');
   return reply(200,{status:'ok',report:granularity===null?summarizeSponsorshipRecords(snapshot.rows,{complete:true}):summarizeSponsorshipPeriods(snapshot.rows,{complete:true,granularity})});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
