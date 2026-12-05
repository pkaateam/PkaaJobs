// Read-only historical quotation cohorts. No sales, payment or activation.
const DAY=86400000;
const date=v=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000;
const flags=['salesVerified','revenueVerified','paymentActionsEnabled','activationEnabled'];
export function quotationTrendFilter(input){
 const keys=['startDate','endDate','period'];
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==3||!keys.every(k=>Object.hasOwn(input,k)))throw Error('Invalid quotation filter');
 const {startDate,endDate,period}=input;
 if(!date(startDate)||!date(endDate)||!['day','week','month','year'].includes(period))throw Error('Invalid quotation filter');
 const start=Date.parse(startDate),end=Date.parse(endDate);
 if(end<=start||end-start>3660*DAY)throw Error('Invalid reporting range');
 const buckets=[];
 for(let t=start;t<end;){
  if(buckets.length>=400)throw Error('Too many reporting periods');
  const d=new Date(t);
  const boundary=period==='day'?t+DAY:period==='week'?t+(7-((d.getUTCDay()+6)%7))*DAY:period==='month'?Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1):Date.UTC(d.getUTCFullYear()+1,0,1);
  const next=Math.min(boundary,end);
  buckets.push(Object.freeze({startDate:d.toISOString().slice(0,10),endDate:new Date(next).toISOString().slice(0,10)}));t=next;
 }
 return Object.freeze({startDate,endDate,period,buckets:Object.freeze(buckets)});
}
export function projectQuotationTrends(report,filter){
 const w=quotationTrendFilter(filter);
 if(!report||report.startDate!==w.startDate||report.endDate!==w.endDate||report.period!==w.period||report.timeZone!=='Asia/Phnom_Penh'||!flags.every(k=>report[k]===false)||!count(report.requestCount)||!count(report.distinctRequestingCompanies)||!Array.isArray(report.buckets)||report.buckets.length!==w.buckets.length)throw Error('Invalid quotation report');
 const buckets=w.buckets.map((b,i)=>{
  const r=report.buckets[i];
  if(!r||r.startDate!==b.startDate||r.endDate!==b.endDate||!['requests','currentlyCancelled','paidRequests','distinctRequestingCompanies'].every(k=>count(r[k]))||Math.max(r.currentlyCancelled,r.paidRequests,r.distinctRequestingCompanies)>r.requests||Boolean(r.requests)!==Boolean(r.distinctRequestingCompanies))throw Error('Invalid reporting period');
  return Object.freeze({...b,requests:r.requests,currentlyCancelled:r.currentlyCancelled,paidRequests:r.paidRequests,distinctRequestingCompanies:r.distinctRequestingCompanies});
 });
 const total=buckets.reduce((n,b)=>n+b.requests,0),sumCompanies=buckets.reduce((n,b)=>n+b.distinctRequestingCompanies,0),maxCompanies=Math.max(...buckets.map(b=>b.distinctRequestingCompanies));
 if(total!==report.requestCount||report.distinctRequestingCompanies<maxCompanies||report.distinctRequestingCompanies>Math.min(sumCompanies,total))throw Error('Inconsistent reporting totals');
 return Object.freeze({startDate:w.startDate,endDate:w.endDate,period:w.period,timeZone:'Asia/Phnom_Penh',buckets:Object.freeze(buckets),requestCount:total,distinctRequestingCompanies:report.distinctRequestingCompanies,salesVerified:false,revenueVerified:false,paymentActionsEnabled:false,activationEnabled:false});
}
export function createBusinessQuotationTrendsClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted reporting configuration required');
 let identity=null,operation=null;
 function sync(){
  const s=getSession(),next=enabled===true&&uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true?s.owner+':'+s.generation:null;
  if(!next||next!==identity){operation?.abort();operation=null;identity=next;}return Boolean(next);
 }
 function cancel(){operation?.abort();operation=null;}
 async function load(filter){
  const w=quotationTrendFilter(filter),body={startDate:w.startDate,endDate:w.endDate,period:w.period};
  if(!sync())throw Error('Quotation trends unavailable');
  cancel();const controller=new AbortController(),original=identity;operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Reporting session changed');return getSession();};
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
   const response=await fetchImpl(origin+'/business-admin/quotation-trends',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Report unavailable');
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
   try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>131072)throw Error('Report too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
   guard();const data=JSON.parse(raw);if(data?.status!=='ok')throw Error('Report unavailable');return projectQuotationTrends(data.report,body);
  }catch{throw Error('Quotation trends unavailable');}finally{if(operation===controller)operation=null;}
 }
 return Object.freeze({sync,load,cancel});
}
