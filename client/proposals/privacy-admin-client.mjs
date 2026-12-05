// Inactive privacy administrator browser client. No deletion endpoint.
const routes={list:'/privacy-admin/requests',review:'/privacy-admin/decisions'};
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const active=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
const states=['pending_review','under_review','closed_without_action'];
const types=['account-erasure-review','data-access-review','data-correction-review'];
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
export function createPrivacyAdminClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted client configuration required');
 return async function request(kind,input,signal){
  if(enabled!==true||!Object.hasOwn(routes,kind))throw Error('Privacy review unavailable');
  const start=getSession();if(!active(start))throw Error('Administrator session required');
  const owner=start.owner,generation=start.generation;
  const guard=()=>{const s=getSession();if(signal?.aborted||!active(s)||s.owner!==owner||s.generation!==generation)throw Error('Session changed');return s;};
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid request');
  const body=JSON.stringify(input);if(new TextEncoder().encode(body).length>2048)throw Error('Request too large');
  await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  const response=await fetchImpl(origin+routes[kind],{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  guard();
  if(!(kind==='review'?[200,201]:[200]).includes(response.status)||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!response.body)throw Error('Privacy request failed');
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>65536)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
  const result=JSON.parse(raw);guard();
  if(kind==='review'){
   if(result?.status!=='recorded'||result.accountDeleted!==false||result.eventId!==input.eventId||result.requestId!==input.requestId||result.reviewState!==input.nextState)throw Error('Review receipt unconfirmed');
   return {eventId:result.eventId,requestId:result.requestId,reviewState:result.reviewState,accountDeleted:false};
  }
  const page=result?.page;
  if(result?.status!=='ok'||page?.deletionEnabled!==false||!Array.isArray(page.records)||page.records.length>Math.min(50,input.limit??25))throw Error('Invalid directory');
  const records=page.records.map(r=>{
   if(!id(r?.ownerId)||r.ownerId===owner||!id(r.requestId)||!states.includes(r.reviewState)||!types.includes(r.type)||!stamp(r.createdAt))throw Error('Invalid record');
   return {ownerId:r.ownerId,requestId:r.requestId,type:r.type,reviewState:r.reviewState,createdAt:r.createdAt};
  });
  const c=page.nextCursor;
  if(c!==null&&(!id(c?.owner_id)||!id(c?.request_id)||!stamp(c?.created_at)))throw Error('Invalid cursor');
  return {records,nextCursor:c===null?null:{owner_id:c.owner_id,request_id:c.request_id,created_at:c.created_at},deletionEnabled:false};
 };
}
