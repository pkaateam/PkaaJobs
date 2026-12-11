import {activeDisputeAdmin} from './dispute-admin-queue-client.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const transitions={pending:{in_review:'review_started'},in_review:{resolved:'review_completed',dismissed:'closed_without_action'}};
export function createDisputeAdminDecisionClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 return async(input,signal)=>{
  if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin))throw Error('Unavailable');
  const start=getSession(),{requestId,disputeId,priorStatus,nextStatus,confirmation}=input??{};
  const reasonCode=typeof priorStatus==='string'&&typeof nextStatus==='string'&&Object.hasOwn(transitions,priorStatus)&&Object.hasOwn(transitions[priorStatus],nextStatus)?transitions[priorStatus][nextStatus]:null;
  if(!activeDisputeAdmin(start)||!uuid(requestId)||!uuid(disputeId)||!reasonCode||confirmation!==true)throw Error('Invalid decision');
  const guard=()=>{const s=getSession();if(signal?.aborted||!activeDisputeAdmin(s)||s.owner!==start.owner||s.generation!==start.generation)throw Error('Session changed');return s;};
  await ensureSession();const token=guard().accessToken;
  if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
  let r;
  try{r=await fetchImpl(origin+'/administrator/disputes/decisions',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({requestId,disputeId,priorStatus,nextStatus,reasonCode,confirmation:true}),credentials:'omit',mode:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});}catch{guard();return {status:'outcome_unconfirmed'};}
  guard();
  if(r.status===409)return {status:'conflict'};
  if(r.status!==200||!r.body||r.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return {status:'outcome_unconfirmed'};
  const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
  try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>2048)throw Error('Oversize');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();const x=JSON.parse(raw);guard();if(x?.status==='recorded'&&x.requestId===requestId&&x.disputeId===disputeId&&x.reviewStatus===nextStatus)return {status:'recorded',requestId,disputeId,reviewStatus:nextStatus};}
  catch{guard();}finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  return {status:'outcome_unconfirmed'};
 };
}
