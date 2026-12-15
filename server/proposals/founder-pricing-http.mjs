// Private pricing API. Recording an immutable revision is not publication.
import {createFounderPriceStore} from './founder-price-store.mjs';
import {createFounderPriceDirectory} from './founder-price-directory.mjs';
import {buildEmployerServiceCatalog} from './employer-service-catalog.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
async function input(request){
 if(!request.body||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||''))throw Error('Invalid body');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Body too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 const value=JSON.parse(raw);
 if(!value||typeof value!=='object'||Array.isArray(value)||!plans.has(value.planId))throw Error('Invalid price request');
 return value;
}
export function createFounderPricingHandler({enabled=false,allowRead=false,allowRecord=false,origin,founderId,authorizeRequest,connect,verifyCredential,now=Date.now}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof authorizeRequest!=='function'||!id(founderId))throw Error('Explicit trusted founder configuration required');
 const directory=createFounderPriceDirectory({enabled,connect,verifyCredential,now}),record=createFounderPriceStore({enabled,connect,verifyCredential,now});
 return async request=>{
  const url=new URL(request.url),read=url.pathname==='/business-admin/price-revisions',write=url.pathname==='/business-admin/price-record';
  if(!read&&!write)return reply(404,{status:'not_found'});
  if(enabled!==true||(read&&allowRead!==true)||(write&&allowRecord!==true))return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.search)return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorizeRequest(credential);}catch{return reply(403,{status:'denied'});}
  if(admission?.actorId!==founderId||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let data;
  try{
   data=await input(request);
   if(read){
    const {planId,revision:exact=null,cursor=null,limit=25}=data;
    if(Object.keys(data).some(k=>!['planId','revision','cursor','limit'].includes(k))||exact!==null&&!revision(exact)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||!revision(cursor.revision)||!stamp(cursor.approved_at))||exact!==null&&cursor!==null)throw Error('Invalid price filter');
    data={planId,revision:exact,cursor,limit};
   }else{
    if(Object.keys(data).length!==5||!['planId','revision','amount','currency','confirmed'].every(k=>Object.hasOwn(data,k))||data.confirmed!==true)throw Error('Explicit confirmation required');
    data={planId:data.planId,revision:data.revision,amount:data.amount,currency:data.currency};
    buildEmployerServiceCatalog({approvedPrices:[data]});
   }
  }catch{return reply(400,{status:'invalid_request'});}
  try{
   if(read){
    const page=await directory(credential,founderId,data);
    if(page.paymentActionsEnabled!==false||page.publicationActionsEnabled!==false||!Array.isArray(page.records)||page.records.length>data.limit)throw Error('Price history unconfirmed');
    return reply(200,{status:'ok',page});
   }
   const result=await record(credential,founderId,data);
   if(result.recorded!==true||result.published!==false||result.checkoutEnabled!==false||result.entitlementGranted!==false||['planId','revision','amount','currency'].some(k=>result[k]!==data[k]))throw Error('Price record unconfirmed');
   return reply(201,{status:'recorded',price:result});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
