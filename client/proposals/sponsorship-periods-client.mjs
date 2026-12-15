// Read-only sponsorship reporting; exact decimal strings, no payment actions.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const granularities=['day','month','year'],statuses=['pending','paid','failed','refunded'];
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000;
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,15})\.\d{2}$/.test(v);
const active=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
function validPeriod(v,g){
 if(typeof v!=='string'||!({day:/^\d{4}-\d{2}-\d{2}$/,month:/^\d{4}-\d{2}$/,year:/^\d{4}$/}[g]).test(v))return false;
 const date=v+(g==='year'?'-01-01':g==='month'?'-01':'')+'T00:00:00.000Z';
 return Number.isFinite(Date.parse(date))&&new Date(date).toISOString()===date;
}
export function projectSponsorshipPeriods(report,granularity){
 if(!granularities.includes(granularity)||report?.granularity!==granularity||report.timeZone!=='UTC'||report.dateBasis!=='record_created_at'||report.paymentActionsEnabled!==false||!count(report.recordCount)||!Array.isArray(report.periods)||report.periods.length>report.recordCount)throw Error('Invalid period report');
 let total=0,last='';
 const periods=report.periods.map(p=>{
  if(!validPeriod(p?.period,granularity)||p.period<=last||!count(p.recordCount)||p.recordCount===0||!Array.isArray(p.currencies)||!p.currencies.length||p.currencies.length>2)throw Error('Invalid reporting period');
  last=p.period;let subtotal=0;const seen=new Set();
  const currencies=p.currencies.map(c=>{
   if(!['USD','KHR'].includes(c?.currency)||seen.has(c.currency)||!c.statuses||typeof c.statuses!=='object'||Object.keys(c.statuses).length!==4)throw Error('Invalid currency summary');
   seen.add(c.currency);let currencyCount=0;
   const metrics=Object.fromEntries(statuses.map(k=>{
    const r=c.statuses[k];if(!Object.hasOwn(c.statuses,k)||!count(r?.count)||!amount(r.recordedAmount)||r.count===0&&r.recordedAmount!=='0.00')throw Error('Invalid recorded totals');
    currencyCount+=r.count;return [k,Object.freeze({count:r.count,recordedAmount:r.recordedAmount})];
   }));
   if(!currencyCount)throw Error('Empty currency summary');
   subtotal+=currencyCount;return Object.freeze({currency:c.currency,statuses:Object.freeze(metrics)});
  });
  if(subtotal!==p.recordCount)throw Error('Inconsistent period count');total+=subtotal;
  return Object.freeze({period:p.period,recordCount:p.recordCount,currencies:Object.freeze(currencies)});
 });
 if(total!==report.recordCount)throw Error('Incomplete period report');
 return Object.freeze({granularity,timeZone:'UTC',dateBasis:'record_created_at',recordCount:total,periods:Object.freeze(periods),paymentActionsEnabled:false});
}
export function createSponsorshipPeriodsClient({enabled=false,origin,getSession,ensureSession,fetchImpl=globalThis.fetch}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||[getSession,ensureSession,fetchImpl].some(f=>typeof f!=='function'))throw Error('Trusted reporting configuration required');
 let identity=null,operation=null;
 function sync(){const s=getSession(),next=enabled===true&&active(s)?s.owner+':'+s.generation:null;if(!next||next!==identity){operation?.abort();operation=null;identity=next;}return Boolean(next);}
 async function load(granularity){
  if(!granularities.includes(granularity)||!sync())throw Error('Report unavailable');
  operation?.abort();const controller=new AbortController(),original=identity;operation=controller;
  const guard=()=>{if(!sync()||identity!==original||operation!==controller||controller.signal.aborted)throw Error('Reporting session changed');return getSession();};
  try{
   await ensureSession();const token=guard().accessToken;
   if(typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))throw Error('Credential unavailable');
   const response=await fetchImpl(origin+'/business/sponsorship-report/'+granularity,{method:'POST',headers:{Authorization:'Bearer '+token},credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});
   guard();if(response.status!==200||!response.body||response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')throw Error('Report unavailable');
   const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let raw='',size=0;
   try{while(true){const {done,value}=await reader.read();guard();if(done)break;size+=value.byteLength;if(size>8388608)throw Error('Report too large');raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}
   catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
   guard();const data=JSON.parse(raw);if(data?.status!=='ok')throw Error('Report unavailable');return projectSponsorshipPeriods(data.report,granularity);
  }catch{throw Error('Report unavailable');}finally{if(operation===controller)operation=null;}
 }
 return Object.freeze({sync,load});
}

// Export only validated aggregate values. No raw identifiers or free text.
// Dates, currencies, amounts and status labels are strictly constrained.
export function exportSponsorshipPeriodsCsv(report,granularity){
 const verified=projectSponsorshipPeriods(report,granularity);
 const rows=[['granularity','time_zone','date_basis','period','currency','recorded_status','count','recorded_amount']];
 for(const p of verified.periods)for(const c of [...p.currencies].sort((a,b)=>a.currency.localeCompare(b.currency)))for(const status of statuses){
  const metric=c.statuses[status];
  rows.push([granularity,'UTC','record_created_at',p.period,c.currency,status,String(metric.count),metric.recordedAmount]);
 }
 return Object.freeze({filename:'pkaajobs-sponsorship-'+granularity+'-review.csv',content:rows.map(row=>row.join(',')).join('\r\n')+'\r\n',recordCount:verified.recordCount});
}
