// Review-only aggregate client. No delivery, retries, mutation or persistent cache.
const DAY=86400000;
const date=v=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000;
const outcomes=['claimed','delivered','not_sent','uncertain'],categories=['ci_result','security_alert','infrastructure_alert','daily_report'];
const flags=Object.freeze({deliveryEnabled:false,retryEnabled:false,mutationEnabled:false});
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export function notificationAnalyticsFilter(input){
 if(!exact(input,['startDate','endDate','period']))throw Error('Invalid notification analytics filter');
 const {startDate,endDate,period}=input;
 if(!date(startDate)||!date(endDate)||!['day','month','year'].includes(period))throw Error('Invalid notification analytics filter');
 const start=Date.parse(startDate),end=Date.parse(endDate);
 if(end<=start||end-start>3660*DAY)throw Error('Invalid reporting range');
 const buckets=[];
 for(let t=start;t<end;){
  if(buckets.length>=400)throw Error('Too many reporting periods');
  const d=new Date(t),boundary=period==='day'?t+DAY:period==='month'?Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1):Date.UTC(d.getUTCFullYear()+1,0,1),next=Math.min(end,boundary);
  buckets.push(Object.freeze({startDate:d.toISOString().slice(0,10),endDate:new Date(next).toISOString().slice(0,10)}));t=next;
 }
 return Object.freeze({startDate,endDate,period,buckets:Object.freeze(buckets)});
}
function projectCounts(r){
 if(!r||!count(r.receiptCount)||!count(r.manualReviewRequired)||!exact(r.outcomes,outcomes)||!exact(r.categories,categories))throw Error('Invalid receipt aggregates');
 const project=(source,keys)=>Object.freeze(Object.fromEntries(keys.map(k=>{if(!count(source[k]))throw Error('Invalid receipt count');return [k,source[k]];})));
 const o=project(r.outcomes,outcomes),c=project(r.categories,categories),sum=v=>Object.values(v).reduce((a,b)=>a+b,0);
 if(sum(o)!==r.receiptCount||sum(c)!==r.receiptCount||r.manualReviewRequired!==o.claimed+o.uncertain)throw Error('Inconsistent receipt aggregates');
 return Object.freeze({receiptCount:r.receiptCount,outcomes:o,categories:c,manualReviewRequired:r.manualReviewRequired});
}
export function projectFounderNotificationAnalytics(report,filter){
 const w=notificationAnalyticsFilter(filter);
 if(!report||report.startDate!==w.startDate||report.endDate!==w.endDate||report.period!==w.period||report.timeZone!=='UTC'||!Object.keys(flags).every(k=>report[k]===false)||!Array.isArray(report.buckets)||report.buckets.length!==w.buckets.length)throw Error('Invalid notification report');
 const buckets=w.buckets.map((b,i)=>{const r=report.buckets[i];if(r?.startDate!==b.startDate||r.endDate!==b.endDate)throw Error('Invalid period');return Object.freeze({...b,...projectCounts(r)});});
 const totals=projectCounts(report.totals),sum=fn=>buckets.reduce((n,b)=>n+fn(b),0);
 if(sum(b=>b.receiptCount)!==totals.receiptCount||sum(b=>b.manualReviewRequired)!==totals.manualReviewRequired||outcomes.some(k=>sum(b=>b.outcomes[k])!==totals.outcomes[k])||categories.some(k=>sum(b=>b.categories[k])!==totals.categories[k]))throw Error('Inconsistent reporting totals');
 return Object.freeze({startDate:w.startDate,endDate:w.endDate,period:w.period,timeZone:'UTC',buckets:Object.freeze(buckets),totals,...flags});
}
export function exportFounderNotificationAnalyticsCsv(report,filter){
 const r=projectFounderNotificationAnalytics(report,filter),lines=['scope,start_date_utc,end_date_exclusive_utc,receipt_count,'+outcomes.join(',')+','+categories.join(',')+',manual_review_required'];
 for(const b of r.buckets)lines.push(['reservation_cohort_current_outcome',b.startDate,b.endDate,b.receiptCount,...outcomes.map(k=>b.outcomes[k]),...categories.map(k=>b.categories[k]),b.manualReviewRequired].join(','));
 return Object.freeze({filename:'pkaajobs-founder-notification-analytics.csv',content:lines.join('\r\n')+'\r\n',recordCount:r.totals.receiptCount});
}
export function createFounderNotificationAnalyticsClient({enabled=false,origin,founderId,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!id(founderId)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted notification analytics configuration required');
 let identity=null,operation=null;
 function cancel(){operation?.abort();operation=null;}
 function sync(){const s=getSession(),next=enabled===true&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;if(!next||next!==identity){cancel();identity=next;}return Boolean(next);}
 async function load(filter){
  const w=notificationAnalyticsFilter(filter),body={startDate:w.startDate,endDate:w.endDate,period:w.period};
  if(!sync())throw Error('Notification analytics unavailable');
  cancel();const controller=new AbortController(),original=identity;operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Reporting session changed');return getSession();};
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
   const response=await fetchImpl(origin+'/business-admin/notification-analytics',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   // Cancel unread private response bodies on stale authorization or an
   // invalid response envelope; never parse an unauthorized report.
   try{
    guard();if(response.status!==200||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Report unavailable');
   }catch(error){try{await response.body?.cancel();}catch{}throw error;}
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let size=0,raw='';
   try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>262144)throw Error('Report too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
   guard();const data=JSON.parse(raw);if(data?.status!=='ok')throw Error('Report unavailable');return projectFounderNotificationAnalytics(data.report,body);
  }catch{throw Error('Notification analytics unavailable');}finally{if(operation===controller)operation=null;}
 }
 return Object.freeze({sync,load,cancel});
}
