// Disabled-by-default review routes. No financial mutations or entitlement changes.
// Both dependencies must be trusted server adapters. readSnapshot must revalidate
// the session and administrator role while reading the complete authorized scope.
import {buildBusinessReview,exportBusinessReviewCsv} from './business-review-overview.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{...headers,'Content-Type':'application/json; charset=utf-8'}});
export function createBusinessReviewHandler({enabled=false,origin,authorizeRequest,readSnapshot}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function'||typeof readSnapshot!=='function')throw Error('Trusted business review configuration required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||request.body!==null)return reply(400,{status:'invalid_request'});
  if(!['/business-review','/business-review/export'].includes(url.pathname))return reply(404,{status:'not_found'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorizeRequest(credential);}catch{return reply(403,{status:'denied'});}
  if(typeof admission?.actorId!=='string'||!uuid.test(admission.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  try{
   const snapshot=await readSnapshot(credential,admission.actorId);
   if(snapshot?.actor?.id!==admission.actorId||snapshot.complete!==true)throw Error('Snapshot unconfirmed');
   // Explicit projection prevents extra caller-supplied fields influencing review.
   const input={actor:snapshot.actor,records:snapshot.records,statements:snapshot.statements,configuration:snapshot.configuration,complete:true};
   if(url.pathname==='/business-review/export'){
    const csv=exportBusinessReviewCsv(input);
    return new Response(csv.content,{status:200,headers:{...headers,'Content-Type':csv.contentType,'Content-Disposition':'attachment; filename="'+csv.filename+'"'}});
   }
   return reply(200,{status:'ok',review:buildBusinessReview(input)});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
