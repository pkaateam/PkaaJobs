// Founder-only subscription review API; never activates billing or entitlements.
import {createFounderSubscriptionReviewStore} from './founder-subscription-review-store.mjs';
import {createFounderSubscriptionReviewDirectory} from './founder-subscription-review-directory.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const inactive=v=>v&&['subscriptionCreated','paymentCollected','entitlementGranted','autoRenewalEnabled','activationEnabled'].every(k=>v[k]===false);
async function input(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const v=JSON.parse(raw);if(!v||typeof v!=='object'||Array.isArray(v)||!id(v.requestId)||!id(v.companyId))throw Error('Invalid review input');return v;
}
export function createFounderSubscriptionReviewHandler({enabled=false,allowRead=false,allowDecision=false,origin,founderId,authorizeRequest,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||typeof authorizeRequest!=='function')throw Error('Trusted founder configuration required');
 const list=createFounderSubscriptionReviewDirectory({enabled,founderId,connect,verifyCredential,now}),decide=createFounderSubscriptionReviewStore({enabled,founderId,connect,verifyCredential,now});
 return async request=>{
  const url=new URL(request.url),read=url.pathname==='/business-admin/subscription-review-history',write=url.pathname==='/business-admin/subscription-review-decision';
  if(!read&&!write)return reply(404,{status:'not_found'});
  if(enabled!==true||read&&allowRead!==true||write&&allowDecision!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search||url.hash)return reply(400,{status:'invalid_request'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(admission?.actorId!==founderId||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let data;
  try{
   data=await input(request);
   if(read){
    const {requestId,companyId,eventId=null,cursor=null,limit=25}=data;
    if(Object.keys(data).some(k=>!['requestId','companyId','eventId','cursor','limit'].includes(k))||eventId!==null&&!id(eventId)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!id(cursor.event_id)||!stamp(cursor.created_at))||eventId!==null&&cursor!==null)throw Error('Invalid history filter');
    data={requestId,companyId,eventId,cursor,limit};
   }else{
    const keys=['eventId','requestId','companyId','planId','priceRevision','expectedAmount','expectedCurrency','expectedStatus','expectedPreviousEventId','decision','reason','confirmed'];
    if(Object.keys(data).length!==keys.length||!keys.every(k=>Object.hasOwn(data,k))||data.confirmed!==true||!id(data.eventId)||!['featured-weekly','sponsorship-monthly'].includes(data.planId)||!['quote_review','cancelled'].includes(data.expectedStatus)||data.expectedPreviousEventId!==null&&!id(data.expectedPreviousEventId)||data.eventId===data.expectedPreviousEventId||!['eligible_for_review','defer','reject'].includes(data.decision)||typeof data.reason!=='string'||data.reason.trim().length<10||data.reason.trim().length>500||/[\x00-\x1f\x7f]/.test(data.reason))throw Error('Invalid review decision');
    buildEmployerServiceCatalog({approvedPrices:[{planId:data.planId,revision:data.priceRevision,amount:data.expectedAmount,currency:data.expectedCurrency}]});
   }
  }catch{return reply(400,{status:'invalid_request'});}
  try{
   if(read){
    const page=await list(token,founderId,data);
    if(!inactive(page)||page.quote?.requestId!==data.requestId||page.quote.companyId!==data.companyId||!Array.isArray(page.records)||page.records.length>data.limit)throw Error('Subscription history unconfirmed');
    return reply(200,{status:'ok',page});
   }
   const event=await decide(token,founderId,data);
   if(!inactive(event)||event.recorded!==true||event.previousEventId!==data.expectedPreviousEventId||['eventId','requestId','companyId','planId','priceRevision','decision'].some(k=>event[k]!==data[k]))throw Error('Subscription decision unconfirmed');
   return reply(201,{status:'recorded',event});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
