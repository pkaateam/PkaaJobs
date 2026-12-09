// Browser-side read-only transport proposal. Not loaded by index.html.
// Host must supply current verified administrator session on every request.
// No tokens or results are persisted; no payment/decision write route is exposed.
const endpoints=Object.freeze({services:'/business-admin/service-requests',history:'/business-admin/financial-audit',overview:'/business-review',sponsorship:'/business/sponsorship-report'});
const tokenPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createBusinessDashboardClient({enabled=false,getSession,fetchImpl=globalThis.fetch}={}){
 if(typeof getSession!=='function'||typeof fetchImpl!=='function')throw Error('Trusted dashboard dependencies required');
 let generation=0;const pending=new Map();
 const reset=()=>{generation++;for(const controller of pending.values())controller.abort();pending.clear();};
 const session=async()=>{
  const s=await getSession();
  if(!id(s?.actorId)||s.verified!==true||s.role!=='admin'||typeof s.accessToken!=='string'||s.accessToken.length>16384||!tokenPattern.test(s.accessToken))throw Error('Administrator session unavailable');
  return s;
 };
 async function load(kind,filter){
  if(enabled!==true||!Object.hasOwn(endpoints,kind))throw Error('Business dashboard unavailable');
  const revision=generation;
  pending.get(kind)?.abort();
  const controller=new AbortController();pending.set(kind,controller);
  const current=()=>generation===revision&&pending.get(kind)===controller&&!controller.signal.aborted;
  try{
   const before=await session();
   if(!current())throw Error('Request superseded');
   const request={method:'POST',headers:{Authorization:'Bearer '+before.accessToken},credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal};
   if(kind==='services'||kind==='history'){
    if(filter!==undefined&&(!filter||typeof filter!=='object'||Array.isArray(filter)))throw Error('Invalid filter');
    request.headers['Content-Type']='application/json';request.body=JSON.stringify(filter??{});
    if(new TextEncoder().encode(request.body).length>4096)throw Error('Filter too large');
   }else if(filter!==undefined)throw Error('Unexpected filter');
   const response=await fetchImpl(endpoints[kind],request);
   if(!current()||response.status!==200||!response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))throw Error('Business report unavailable');
   const body=await response.json();
   const after=await session();
   if(!current()||after.actorId!==before.actorId||after.accessToken!==before.accessToken||body?.status!=='ok')throw Error('Administrator session changed');
   const data=kind==='overview'?body.review:kind==='sponsorship'?body.report:body.page;
   if(!data||typeof data!=='object'||Array.isArray(data))throw Error('Invalid business response');
   if(kind==='services'||kind==='history'){
    if(!Array.isArray(data.records)||data.records.length>50||data.paymentActionsEnabled!==false)throw Error('Invalid directory');
   }else if(kind==='overview'&&data.paymentActionsEnabled!==false)throw Error('Invalid overview');
   else if(kind==='sponsorship'&&(!Number.isSafeInteger(data.recordCount)||data.recordCount<0||!Array.isArray(data.currencies)))throw Error('Invalid report');
   return data;
  }finally{if(pending.get(kind)===controller)pending.delete(kind);}
 }
 return Object.freeze({load,reset});
}
