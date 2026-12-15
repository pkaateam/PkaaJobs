// Read-only dashboard controller proposal. No automatic mount or feature activation.
// Host must call reset on sign-out, identity change or permission loss.
import {createBusinessAdminClient} from './business-admin-client.mjs';
const kinds=['services','audit','overview'];
const isId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v));
const choices={services:['quote_review','cancelled'],audit:['acknowledged','investigate','request_evidence']};
const fields={services:['companyId','status'],audit:['paymentId','decision']};
const empty=()=>({status:'idle',records:[],nextCursor:null,data:null});
function normalize(kind,filter){
 const [idKey,choiceKey]=fields[kind];
 if(!filter||typeof filter!=='object'||Array.isArray(filter)||Object.keys(filter).some(k=>![idKey,choiceKey,'limit'].includes(k)))throw Error('Invalid filter');
 const identity=filter[idKey]??null,choice=filter[choiceKey]??null,limit=filter.limit??25;
 if(identity!==null&&!isId(identity)||choice!==null&&!choices[kind].includes(choice)||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid filter');
 return {[idKey]:identity,[choiceKey]:choice,limit};
}
function project(kind,page,filter){
 if(!Array.isArray(page?.records)||page.records.length>filter.limit||page.paymentActionsEnabled!==false)throw Error('Invalid directory');
 const ids=new Set(),cursorKey=kind==='services'?'id':'request_id';
 const records=page.records.map(r=>{
  if(!isId(r?.requestId)||ids.has(r.requestId)||!stamp(r.createdAt))throw Error('Invalid record');
  ids.add(r.requestId);
  if(kind==='services'){
   if(!isId(r.companyId)||!['free-employer','featured-single','featured-weekly','sponsorship-monthly'].includes(r.planId)||!choices.services.includes(r.status)||filter.companyId&&filter.companyId!==r.companyId||filter.status&&filter.status!==r.status)throw Error('Invalid service record');
   if(r.planId==='free-employer'?(r.amount!==null||r.currency!==null||r.priceRevision!==null):typeof r.amount!=='string'||!/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(r.amount)||!/[1-9]/.test(r.amount)||!['USD','KHR'].includes(r.currency)||typeof r.priceRevision!=='string'||!/^[a-zA-Z0-9._-]{1,64}$/.test(r.priceRevision))throw Error('Invalid quote');
   return {requestId:r.requestId,companyId:r.companyId,planId:r.planId,status:r.status,amount:r.amount,currency:r.currency,priceRevision:r.priceRevision,createdAt:r.createdAt};
  }
  if(!isId(r.paymentId)||!choices.audit.includes(r.decision)||!['duplicate_reference','missing_statement','amount_or_currency_mismatch','refund_review','failure_review','settlement_pending','recorded_paid_match','settled_pending_review'].includes(r.disposition)||r.decision==='acknowledged'&&r.disposition!=='recorded_paid_match'||filter.paymentId&&filter.paymentId!==r.paymentId||filter.decision&&filter.decision!==r.decision)throw Error('Invalid audit record');
  return {requestId:r.requestId,paymentId:r.paymentId,decision:r.decision,disposition:r.disposition,createdAt:r.createdAt};
 });
 const c=page.nextCursor,last=records.at(-1);
 if(c!==null&&(!last||records.length!==filter.limit||!isId(c?.[cursorKey])||!stamp(c.created_at)||c[cursorKey]!==last.requestId||c.created_at!==last.createdAt))throw Error('Invalid cursor');
 return {records,nextCursor:c===null?null:{[cursorKey]:c[cursorKey],created_at:c.created_at}};
}
export function createBusinessDashboardController({enabled=false,onChange,...config}={}){
 if(typeof onChange!=='function')throw Error('Dashboard view required');
 const request=createBusinessAdminClient({enabled,...config});
 const states=new Map(kinds.map(k=>[k,empty()])),pending=new Map(),filters=new Map();
 const emit=(kind,state)=>{states.set(kind,state);onChange(kind,structuredClone(state));};
 const reset=()=>{for(const c of pending.values())c.abort();pending.clear();filters.clear();for(const k of kinds)emit(k,empty());};
 async function load(kind,filter={},next=false){
  if(enabled!==true||!kinds.includes(kind))throw Error('Dashboard unavailable');
  if(kind==='overview'&&next)throw Error('No overview pagination');
  const normalized=kind==='overview'?undefined:next?filters.get(kind):normalize(kind,filter);
  const cursor=next?states.get(kind).nextCursor:null;
  if(next&&(!normalized||!cursor))throw Error('No next page');
  pending.get(kind)?.abort();const c=new AbortController();pending.set(kind,c);
  const current=()=>pending.get(kind)===c&&!c.signal.aborted;
  if(normalized)filters.set(kind,normalized);
  emit(kind,{...empty(),status:'loading'});
  try{
   const data=await request(kind,normalized?{...normalized,...(cursor?{cursor}:{})}:undefined,c.signal);
   if(!current())return;
   const state=kind==='overview'?{...empty(),status:'ready',data}:{...empty(),status:'ready',...project(kind,data,normalized)};
   emit(kind,state);
  }catch{if(current())emit(kind,{...empty(),status:'unavailable'});}
  finally{if(pending.get(kind)===c)pending.delete(kind);}
 }
 return Object.freeze({load,next:kind=>load(kind,{},true),reset});
}
