// Read-only business performance client. Never infer revenue or activate services.
const plans=['free-employer','featured-single','featured-weekly','sponsorship-monthly'];
const decisions=['unreviewed','eligible_for_review','defer','reject'];
const flags=['paymentActionsEnabled','subscriptionActivationEnabled','entitlementActivationEnabled'];
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const active=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
export function projectBusinessPerformance(report){
 if(!report||!flags.every(k=>report[k]===false)||!['requestCount','distinctRequestingCompanies','awaitingReview','cancelled'].every(k=>count(report[k]))||report.awaitingReview+report.cancelled!==report.requestCount||report.distinctRequestingCompanies>report.requestCount||Boolean(report.requestCount)!==Boolean(report.distinctRequestingCompanies)||!Array.isArray(report.plans)||report.plans.length!==4)throw Error('Invalid business report');
 const rows=plans.map(planId=>{
  const matches=report.plans.filter(p=>p?.planId===planId),p=matches[0];
  if(matches.length!==1||!['requests','awaitingReview','cancelled'].every(k=>count(p[k]))||p.awaitingReview+p.cancelled!==p.requests)throw Error('Invalid plan summary');
  return Object.freeze({planId,requests:p.requests,awaitingReview:p.awaitingReview,cancelled:p.cancelled});
 });
 for(const [key,total] of [['requests',report.requestCount],['awaitingReview',report.awaitingReview],['cancelled',report.cancelled]])if(rows.reduce((n,p)=>n+p[key],0)!==total)throw Error('Inconsistent plan totals');
 const r=report.recurring,recurring=rows.slice(2);
 if(!r||!['requests','cancelled','distinctRequestingCompanies'].every(k=>count(r[k]))||r.requests!==recurring.reduce((n,p)=>n+p.requests,0)||r.cancelled!==recurring.reduce((n,p)=>n+p.cancelled,0)||r.distinctRequestingCompanies>Math.min(r.requests,report.distinctRequestingCompanies)||Boolean(r.requests)!==Boolean(r.distinctRequestingCompanies)||!r.currentReview||typeof r.currentReview!=='object'||Object.keys(r.currentReview).length!==4||!decisions.every(k=>Object.hasOwn(r.currentReview,k)&&count(r.currentReview[k]))||decisions.reduce((n,k)=>n+r.currentReview[k],0)!==r.requests-r.cancelled)throw Error('Invalid recurring review totals');
 return Object.freeze({requestCount:report.requestCount,distinctRequestingCompanies:report.distinctRequestingCompanies,awaitingReview:report.awaitingReview,cancelled:report.cancelled,plans:Object.freeze(rows),recurring:Object.freeze({requests:r.requests,cancelled:r.cancelled,distinctRequestingCompanies:r.distinctRequestingCompanies,currentReview:Object.freeze(Object.fromEntries(decisions.map(k=>[k,r.currentReview[k]])))}),paymentActionsEnabled:false,subscriptionActivationEnabled:false,entitlementActivationEnabled:false});
}
export function createBusinessPerformanceClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted reporting configuration required');
 let identity=null,operation=null;
 function sync(){const s=getSession(),next=enabled===true&&active(s)?s.owner+':'+s.generation:null;if(!next||next!==identity){operation?.abort();operation=null;identity=next;}return Boolean(next);}
 async function load(){
  if(!sync())throw Error('Report unavailable');
  operation?.abort();const controller=new AbortController(),original=identity;operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Reporting session changed');return getSession();};
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
   const response=await fetchImpl(origin+'/business-admin/performance',{method:'POST',headers:{Authorization:'Bearer '+token},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Report unavailable');
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
   try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>32768)throw Error('Report too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
   guard();const data=JSON.parse(raw);if(data?.status!=='ok')throw Error('Report unavailable');return projectBusinessPerformance(data.report);
  }catch{throw Error('Report unavailable');}finally{if(operation===controller)operation=null;}
 }
 return Object.freeze({sync,load});
}
