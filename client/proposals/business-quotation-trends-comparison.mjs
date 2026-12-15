// Compare adjacent, equal-duration Cambodia calendar quotation cohorts.
// These counts describe quotation creation activity, not sales or revenue growth.
import {quotationTrendFilter,projectQuotationTrends} from './business-quotation-trends-client.mjs';
const DAY=86400000;
const filterOf=r=>({startDate:r?.startDate,endDate:r?.endDate,period:r?.period});
export function previousQuotationFilter(input){
 const current=quotationTrendFilter(input),start=Date.parse(current.startDate),duration=Date.parse(current.endDate)-start;
 const previous={startDate:new Date(start-duration).toISOString().slice(0,10),endDate:current.startDate,period:current.period};
 quotationTrendFilter(previous);
 return Object.freeze(previous);
}
export function compareQuotationTrends(currentReport,previousReport){
 const currentFilter=filterOf(currentReport),previousFilter=previousQuotationFilter(currentFilter);
 const current=projectQuotationTrends(currentReport,currentFilter),previous=projectQuotationTrends(previousReport,previousFilter);
 const total=(r,k)=>k==='requests'?r.requestCount:k==='distinctRequestingCompanies'?r.distinctRequestingCompanies:r.buckets.reduce((sum,b)=>sum+b[k],0);
 const metrics=['requests','paidRequests','distinctRequestingCompanies','currentlyCancelled'].map(code=>{
  const now=total(current,code),before=total(previous,code),change=now-before;
  // Current cancellation status is a cohort attribute, not a historical cancellation event count.
  const changeBasisPoints=before===0?null:Math.sign(change)*Math.round(Math.abs(change)*10000/before);
  return Object.freeze({code,current:now,previous:before,change,changeBasisPoints});
 });
 return Object.freeze({current:Object.freeze(currentFilter),previous:previousFilter,days:(Date.parse(current.endDate)-Date.parse(current.startDate))/DAY,timeZone:'Asia/Phnom_Penh',metrics:Object.freeze(metrics),scope:'Adjacent equal-duration quotation creation cohorts; current cancellation status only. Separate report snapshots, not historical sales or revenue.',salesVerified:false,revenueVerified:false,activationEnabled:false});
}
