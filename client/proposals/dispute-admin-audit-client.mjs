import {activeDisputeAdmin} from './dispute-admin-queue-client.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
export function createDisputeAdminAuditClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 return async(input,signal)=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin))throw Error('Unavailable');
  const start=getSession(),{disputeId}=input??{};
  if(!activeDisputeAdmin(start)||!uuid(disputeId))throw Error('Invalid lookup');
  const guard=()=>{const s=getSession();if(signal?.aborted||!activeDisputeAdmin(s)||s.owner!==start.owner||s.generation!==start.generation)throw Error('Session changed');return s;};
  await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  let r;
  try{r=await fetchImpl(origin+'/administrator/disputes/audit',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({disputeId}),credentials:'omit',mode:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});}catch{guard();throw Error('Audit unavailable');}
  guard();
  if(r.status!==200||!r.body||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Audit unavailable');
  const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Oversize');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();const x=JSON.parse(raw);guard();if(!Array.isArray(x?.items)||x.items.length>2)throw Error('Invalid audit');return x.items.map((r,i)=>{if(!uuid(r?.requestId)||typeof r.createdAt!=='string'||!Number.isFinite(Date.parse(r.createdAt))||[r.priorStatus,r.nextStatus,r.reasonCode].some(v=>typeof v!=='string')||!['pending:in_review:review_started','in_review:resolved:review_completed','in_review:dismissed:closed_without_action'].includes([r.priorStatus,r.nextStatus,r.reasonCode].join(':'))||(i===0&&r.priorStatus!=='pending')||(i===1&&(r.priorStatus!==x.items[0].nextStatus||r.requestId===x.items[0].requestId)))throw Error('Invalid audit row');return {requestId:r.requestId,priorStatus:r.priorStatus,nextStatus:r.nextStatus,reasonCode:r.reasonCode,createdAt:r.createdAt};});}
  catch{guard();}finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  throw Error('Audit unavailable');
 };
}
