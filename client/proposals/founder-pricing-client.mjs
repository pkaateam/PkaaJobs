// Founder-only pricing client. Private revision recording never publishes a price.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=new Set(['featured-single','featured-weekly','sponsorship-monthly']);
const revision=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v);
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(v)&&/[1-9]/.test(v);
const validPrice=v=>plans.has(v?.planId)&&revision(v.revision)&&amount(v.amount)&&['USD','KHR'].includes(v.currency);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const samePrice=(a,b)=>['planId','revision','amount','currency'].every(k=>a[k]===b[k]);
const priceKey=v=>v.planId+':'+v.revision;
async function read(response,guard){
 if(response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!response.body)throw Error('Pricing response invalid');
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
 try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>65536)throw Error('Pricing response too large');raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}
 catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
}
export function createFounderPricingClient({enabled=false,origin,founderId,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!uuid(founderId)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted founder client configuration required');
 let identity=null,operation=null;const attempts=new Map();
 const active=s=>enabled===true&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0;
 function sync(){
  const s=getSession(),next=active(s)?s.owner+':'+s.generation:null;
  if(next!==identity||!next){operation?.abort();operation=null;attempts.clear();identity=next;}
  return Boolean(next);
 }
 async function perform(path,payload,expected,handle,beforeSend=()=>{}){
  if(!sync()||operation)throw Error('Pricing operation unavailable');
  const original=identity,controller=new AbortController();operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Founder session changed');return getSession();};
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Founder credential unavailable');
   beforeSend();
   const response=await fetchImpl(origin+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==expected)throw Error('Pricing operation unconfirmed');
   const data=await read(response,guard);guard();return handle(data);
  }catch{throw Error('Pricing operation unconfirmed; review the original revision before retrying');}
  finally{if(operation===controller)operation=null;}
 }
 async function history({planId,revision:exact=null,cursor=null,limit=25}={}){
  if(!plans.has(planId)||exact!==null&&!revision(exact)||!Number.isInteger(limit)||limit<1||limit>50||cursor!==null&&(!revision(cursor?.revision)||!stamp(cursor?.approved_at))||exact!==null&&cursor!==null)throw Error('Invalid price filter');
  return perform('/business-admin/price-revisions',{planId,revision:exact,cursor,limit},200,data=>{
   const page=data?.page;
   if(data?.status!=='ok'||page?.paymentActionsEnabled!==false||page.publicationActionsEnabled!==false||!Array.isArray(page.records)||page.records.length>limit||exact!==null&&(page.records.length>1||page.nextCursor!==null))throw Error('Invalid price page');
   let previous=cursor;const seen=new Set();
   const records=page.records.map(r=>{
    if(!validPrice(r)||r.planId!==planId||seen.has(r.revision)||!stamp(r.approvedAt)||exact!==null&&r.revision!==exact||previous&&(r.approvedAt>previous.approved_at||r.approvedAt===previous.approved_at&&r.revision>=previous.revision))throw Error('Invalid price row');
    seen.add(r.revision);previous={revision:r.revision,approved_at:r.approvedAt};
    return Object.freeze({planId:r.planId,revision:r.revision,amount:r.amount,currency:r.currency,approvedAt:r.approvedAt});
   });
   if(page.nextCursor!==null&&(records.length!==limit||page.nextCursor?.revision!==previous?.revision||page.nextCursor?.approved_at!==previous?.approved_at))throw Error('Invalid price cursor');
   if(exact!==null&&records.length===1){const row=records[0],key=priceKey(row),attempt=attempts.get(key);if(attempt&&samePrice(attempt,row))attempts.set(key,{...attempt,state:'recorded'});}
   return Object.freeze({records:Object.freeze(records),nextCursor:page.nextCursor===null?null:Object.freeze({...previous}),paymentActionsEnabled:false,publicationActionsEnabled:false});
  });
 }
 async function record({planId,revision,amount,currency,confirmed=false}={}){
  const price={planId,revision,amount,currency},key=priceKey(price);
  if(!sync()||confirmed!==true||!validPrice(price)||attempts.has(key)||attempts.size>=100)throw Error('Explicitly confirm a new revision; review existing revision history');
  return perform('/business-admin/price-record',{...price,confirmed:true},201,data=>{
   const r=data?.price;
   if(data?.status!=='recorded'||!r||!samePrice(price,r)||r.recorded!==true||r.published!==false||r.checkoutEnabled!==false||r.entitlementGranted!==false)throw Error('Price not confirmed');
   attempts.set(key,{...price,state:'recorded'});
   return Object.freeze({...price,recorded:true,published:false,checkoutEnabled:false,entitlementGranted:false});
  },()=>attempts.set(key,{...price,state:'unconfirmed'}));
 }
 function status(planId,revision){if(!sync())return null;const attempt=attempts.get(priceKey({planId,revision}));return attempt?attempt.state:null;}
 return Object.freeze({sync,history,record,status});
}
