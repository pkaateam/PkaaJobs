// Disabled-by-default read-only administration routes.
// Trusted directory adapters must independently revalidate the current administrator
// and bind their queries to the admitted identity. No payment or service mutations.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization','Referrer-Policy':'no-referrer','Content-Type':'application/json; charset=utf-8'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const routes={'/business-admin/service-requests':{field:'companyId',choice:'status',values:['quote_review','cancelled'],cursorId:'id'},'/business-admin/financial-audit':{field:'paymentId',choice:'decision',values:['acknowledged','investigate','request_evidence'],cursorId:'request_id'},'/business-admin/service-cancellations':{field:'companyId',requestField:'requestId',cursorId:'event_id'}};
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
async function readFilter(request,route){
 if(request.body===null)return {};
 if(request.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Invalid content type');
 const reader=request.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let count=0,raw='';
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   count+=value.byteLength;if(count>4096){await reader.cancel();throw Error('Request too large');}
   raw+=decoder.decode(value,{stream:true});
  }
  raw+=decoder.decode();
 }finally{reader.releaseLock();}
 const value=JSON.parse(raw);
 if(!object(value)||Object.keys(value).some(k=>![route.field,route.choice,route.requestField,'limit','cursor'].filter(Boolean).includes(k)))throw Error('Unknown filter');
 const filter={};
 if(Object.hasOwn(value,route.field)){if(value[route.field]!==null&&!id(value[route.field]))throw Error('Invalid identity');filter[route.field]=value[route.field];}
 if(route.choice&&Object.hasOwn(value,route.choice)){if(value[route.choice]!==null&&!route.values.includes(value[route.choice]))throw Error('Invalid state');filter[route.choice]=value[route.choice];}
 if(route.requestField&&Object.hasOwn(value,route.requestField)){if(value[route.requestField]!==null&&!id(value[route.requestField]))throw Error('Invalid request identity');filter[route.requestField]=value[route.requestField];}
 if(Object.hasOwn(value,'limit')){if(!Number.isInteger(value.limit)||value.limit<1||value.limit>50)throw Error('Invalid limit');filter.limit=value.limit;}
 if(Object.hasOwn(value,'cursor')){
  const c=value.cursor;
  if(c!==null&&(!object(c)||Object.keys(c).length!==2||!Object.hasOwn(c,route.cursorId)||!Object.hasOwn(c,'created_at')||!id(c[route.cursorId])||!stamp(c.created_at)))throw Error('Invalid cursor');
  filter.cursor=c===null?null:{[route.cursorId]:c[route.cursorId],created_at:c.created_at};
 }
 if(route.requestField&&filter[route.requestField]&&filter.cursor)throw Error('Exact request lookup cannot use a cursor');
 return filter;
}
export function createBusinessDirectoryHandler({enabled=false,origin,authorizeRequest,listServiceRequests,listFinancialAudit,listServiceCancellations=async()=>{throw Error('Cancellation directory unavailable');}}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[authorizeRequest,listServiceRequests,listFinancialAudit,listServiceCancellations].some(f=>typeof f!=='function'))throw Error('Trusted directory configuration required');
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  if(request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  const url=new URL(request.url);
  if(url.search)return reply(400,{status:'invalid_request'});
  if(!Object.hasOwn(routes,url.pathname))return reply(404,{status:'not_found'});
  const token=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!token||token.length>16384)return reply(401,{status:'unauthorized'});
  let admission;
  try{admission=await authorizeRequest(token);}catch{return reply(403,{status:'denied'});}
  if(!id(admission?.actorId)||typeof admission.allowed!=='boolean')return reply(403,{status:'denied'});
  if(!admission.allowed)return reply(429,{status:'rate_limited'});
  let filter;
  try{filter=await readFilter(request,routes[url.pathname]);}catch{return reply(400,{status:'invalid_request'});}
  try{
   const list=url.pathname==='/business-admin/service-requests'?listServiceRequests:url.pathname==='/business-admin/service-cancellations'?listServiceCancellations:listFinancialAudit;
   const page=await list(token,admission.actorId,filter);
   if(!Array.isArray(page?.records)||page.records.length>(filter.limit??25)||page.paymentActionsEnabled!==false)throw Error('Directory response unconfirmed');
   return reply(200,{status:'ok',page});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
