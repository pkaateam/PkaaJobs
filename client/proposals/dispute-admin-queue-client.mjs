// Review-only browser client. No persistent cache or mutation actions.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export const activeDisputeAdmin=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
export function createDisputeAdminQueueClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(enabled!==true)return async()=>{throw Error('Review unavailable');};
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Invalid review configuration');
 return async({after=null,limit=25}={},signal)=>{
  const start=getSession();if(!activeDisputeAdmin(start)||!Number.isInteger(limit)||limit<1||limit>50||(after!==null&&!id(after)))throw Error('Invalid review request');
  const guard=()=>{const s=getSession();if(signal?.aborted||!activeDisputeAdmin(s)||s.owner!==start.owner||s.generation!==start.generation)throw Error('Session changed');return s;};
  await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  const query=new URLSearchParams({limit:String(limit)});if(after)query.set('after',after);
  const r=await fetchImpl(origin+'/administrator/disputes/queue?'+query,{method:'GET',headers:{Authorization:'Bearer '+token},credentials:'omit',mode:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
  guard();if(r.status!==200||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json'||!r.body)throw Error('Review unavailable');
  const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',bytes=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;bytes+=value.byteLength;if(bytes>32768)throw Error('Response too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}catch(e){try{await reader.cancel();}catch{}throw e;}finally{reader.releaseLock();}
  const result=JSON.parse(raw);guard();
  if(!Array.isArray(result?.items)||result.items.length>limit)throw Error('Invalid queue');
  let previous=after??'';
  const items=result.items.map(x=>{if(!id(x?.id)||x.id<=previous||!['application_process','vacancy_terms','recruitment_outcome'].includes(x.category)||!['pending','in_review'].includes(x.status))throw Error('Invalid row');previous=x.id;return {id:x.id,category:x.category,status:x.status};});
  if(result.nextCursor!==null&&(!id(result.nextCursor)||items.length!==limit||result.nextCursor!==previous))throw Error('Invalid cursor');
  return {items,nextCursor:result.nextCursor};
 };
}
