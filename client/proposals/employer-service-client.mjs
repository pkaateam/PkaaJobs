// Review-only employer quotation client. No payment or activation.
// Pending/uncertain requests retain the original request ID in memory.
// Do not automatically retry an unconfirmed write or mint a replacement ID.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['free-employer','featured-single','featured-weekly','sponsorship-monthly']);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const price=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v);
const active=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedEmployer===true;
async function readJson(response,guard){
 if(!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Quote response unavailable');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
 let size=0,text='';
 try{
  while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>8192)throw Error('Quote response too large');text+=decoder.decode(value,{stream:true});}
  return JSON.parse(text+decoder.decode());
 }catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
}
export function createEmployerServiceClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch,newId=()=>globalThis.crypto.randomUUID()}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl,newId].some(f=>typeof f!=='function'))throw Error('Trusted employer client configuration required');
 let identity=null,operation=null;const attempts=new Map();
 function sync(){
  const s=getSession(),next=enabled===true&&active(s)?s.owner+':'+s.generation:null;
  if(next!==identity||!next){operation?.abort();operation=null;attempts.clear();identity=next;}
  return Boolean(next);
 }
 async function submit({companyId,planId,expectedRevision,expectedAmount,expectedCurrency}={}){
  if(!sync())throw Error('Employer quotation unavailable');
  if(!uuid(companyId)||!plans.has(planId)||(planId==='free-employer'?expectedRevision!==null||expectedAmount!=='0.00'||expectedCurrency!=='USD':!revision(expectedRevision)||!price(expectedAmount)||!/[1-9]/.test(expectedAmount)||!['USD','KHR'].includes(expectedCurrency)))throw Error('Invalid selected quote');
  if(operation)throw Error('Quote submission already in progress');
  const original=identity;
  const owned=s=>Array.isArray(s?.companies)&&s.companies.some(c=>c?.id===companyId&&c.owner_id===s.owner&&c.verification_status==='verified');
  if(!owned(getSession()))throw Error('Verified company required');
  const key=companyId+':'+planId;
  if(attempts.has(key))throw Error('Quote already submitted or unconfirmed; review request history');
  const requestId=newId();if(!uuid(requestId))throw Error('Request identity unavailable');
  const controller=new AbortController();operation=controller;
  const guard=()=>{const s=getSession();if(!sync()||identity!==original||operation!==controller||controller.signal.aborted||!owned(s))throw Error('Employer session changed');return s;};
  let sent=false;
  try{
   await ensureSession();const s=guard(),token=s.accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Employer credential unavailable');
   if(attempts.size>=100)throw Error('Review existing requests before continuing');
   attempts.set(key,{requestId,state:'unconfirmed'});sent=true;
   const response=await fetchImpl(origin+'/business/employer/service-requests',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({companyId,requestId,planId,expectedRevision}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==201)throw Error('Quote not confirmed');
   const data=await readJson(response,guard);guard();
   if(data?.status!=='recorded'||data.requestId!==requestId||data.companyId!==companyId||data.planId!==planId||data.reviewStatus!=='quote_review'||data.paymentCollected!==false||data.entitlementGranted!==false||data.price?.revision!==expectedRevision||data.price?.amount!==expectedAmount||data.price?.currency!==expectedCurrency)throw Error('Quote not confirmed');
   attempts.set(key,{requestId,state:'recorded'});
   return Object.freeze({requestId,companyId,planId,price:Object.freeze({amount:expectedAmount,currency:expectedCurrency,revision:expectedRevision}),reviewStatus:'quote_review',paymentCollected:false,entitlementGranted:false});
  }catch{
   // Unknown server outcome: no automatic retries. Never reveal raw errors.
   if(sent)throw Error('Quote outcome unconfirmed; review request history before retrying');
   throw Error('Quote unavailable');
  }finally{if(operation===controller)operation=null;}
 }
 function status(companyId,planId){if(!sync())return null;const value=attempts.get(companyId+':'+planId);return value?{...value}:null;}
 return Object.freeze({submit,status,sync});
}
