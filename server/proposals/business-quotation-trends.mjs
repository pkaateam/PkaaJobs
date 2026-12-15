// Cambodia calendar quotation cohorts, never historical revenue or cancellation events.
const DAY=86400000,OFFSET=7*3600000;
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const plans=['free-employer','featured-single','featured-weekly','sponsorship-monthly'];
const iso=t=>new Date(t).toISOString().slice(0,10);
const date=v=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&iso(Date.parse(v))===v;
const stamp=v=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
function nextBoundary(t,period){
 const d=new Date(t);
 if(period==='day')return t+DAY;
 if(period==='week')return t+(7-((d.getUTCDay()+6)%7))*DAY;
 if(period==='month')return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1);
 return Date.UTC(d.getUTCFullYear()+1,0,1);
}
export function quotationTrendWindow({startDate,endDate,period}={}){
 if(!date(startDate)||!date(endDate)||!['day','week','month','year'].includes(period))throw Error('Invalid quotation trend window');
 const start=Date.parse(startDate),end=Date.parse(endDate);
 if(end<=start||end-start>3660*DAY)throw Error('Invalid quotation trend range');
 const buckets=[];
 for(let t=start;t<end;){
  if(buckets.length>=400)throw Error('Too many trend periods');
  const next=Math.min(end,nextBoundary(t,period));
  buckets.push(Object.freeze({startDate:iso(t),endDate:iso(next)}));t=next;
 }
 return Object.freeze({startDate,endDate,period,timeZone:'Asia/Phnom_Penh',startUtc:new Date(start-OFFSET).toISOString(),endUtc:new Date(end-OFFSET).toISOString(),buckets:Object.freeze(buckets)});
}
export function summarizeQuotationTrends({startDate,endDate,period,quotes,complete=false}={}){
 const window=quotationTrendWindow({startDate,endDate,period});
 if(complete!==true||!Array.isArray(quotes)||quotes.length>10000)throw Error('Complete bounded quotation population required');
 const rows=window.buckets.map(b=>({...b,start:Date.parse(b.startDate),end:Date.parse(b.endDate),requests:0,currentlyCancelled:0,paidRequests:0,companies:new Set()}));
 const seen=new Set(),companies=new Set();
 for(const q of quotes){
  if(!uuid(q?.requestId)||seen.has(q.requestId)||!uuid(q.companyId)||!plans.includes(q.planId)||!['quote_review','cancelled'].includes(q.status)||!stamp(q.createdAt))throw Error('Invalid quotation record');
  const local=Date.parse(q.createdAt)+OFFSET;
  const bucket=rows.find(b=>local>=b.start&&local<b.end);
  if(!bucket)throw Error('Quotation outside reporting window');
  seen.add(q.requestId);companies.add(q.companyId);bucket.companies.add(q.companyId);bucket.requests++;
  if(q.status==='cancelled')bucket.currentlyCancelled++;
  if(q.planId!=='free-employer')bucket.paidRequests++;
 }
 const buckets=rows.map(b=>Object.freeze({startDate:b.startDate,endDate:b.endDate,requests:b.requests,currentlyCancelled:b.currentlyCancelled,paidRequests:b.paidRequests,distinctRequestingCompanies:b.companies.size}));
 return Object.freeze({startDate,endDate,period,timeZone:window.timeZone,buckets:Object.freeze(buckets),requestCount:quotes.length,distinctRequestingCompanies:companies.size,scope:'Quotation creation cohorts; cancellation status is current, not cancellation activity during each period.',salesVerified:false,revenueVerified:false,paymentActionsEnabled:false,activationEnabled:false});
}
