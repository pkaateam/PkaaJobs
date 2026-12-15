// Review-only receipt creation cohorts, grouped in UTC. Current outcome is
// not a historical delivery event, an attempted-send rate, or a security incident count.
import {projectFounderNotificationHistory} from './telegram-founder-notification-history.mjs';
const DAY=86400000;
const kinds=['ci_result','security_alert','infrastructure_alert','daily_report'];
const outcomes=['claimed','delivered','not_sent','uncertain'];
const iso=t=>new Date(t).toISOString().slice(0,10);
const date=v=>typeof v==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&iso(Date.parse(v))===v;
const counts=keys=>Object.fromEntries(keys.map(k=>[k,0]));
function boundary(t,period){
 const d=new Date(t);
 if(period==='day')return t+DAY;
 if(period==='month')return Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1);
 return Date.UTC(d.getUTCFullYear()+1,0,1);
}
export function notificationAnalyticsWindow({startDate,endDate,period}={}){
 if(!date(startDate)||!date(endDate)||!['day','month','year'].includes(period))throw Error('Invalid notification analytics window');
 const start=Date.parse(startDate),end=Date.parse(endDate);
 if(end<=start||end-start>3660*DAY)throw Error('Invalid notification analytics range');
 const buckets=[];
 for(let t=start;t<end;){
  if(buckets.length>=400)throw Error('Too many reporting periods');
  const next=Math.min(end,boundary(t,period));buckets.push(Object.freeze({startDate:iso(t),endDate:iso(next)}));t=next;
 }
 return Object.freeze({startDate,endDate,period,timeZone:'UTC',startUtc:new Date(start).toISOString(),endUtc:new Date(end).toISOString(),buckets:Object.freeze(buckets)});
}
const bucketOf=range=>({...range,receiptCount:0,outcomes:counts(outcomes),categories:counts(kinds),manualReviewRequired:0});
const freezeBucket=b=>Object.freeze({...b,outcomes:Object.freeze(b.outcomes),categories:Object.freeze(b.categories)});
function increment(bucket,row){
 bucket.receiptCount++;bucket.outcomes[row.outcome]++;bucket.categories[row.kind]++;if(row.manualReviewRequired)bucket.manualReviewRequired++;
}
export function summarizeFounderNotificationAnalytics({startDate,endDate,period,rows,complete=false}={}){
 const window=notificationAnalyticsWindow({startDate,endDate,period});
 if(complete!==true||!Array.isArray(rows)||rows.length>10000)throw Error('Complete bounded receipt population required');
 const buckets=window.buckets.map(bucketOf),total=bucketOf({}),seenReceipts=new Set(),seenEvents=new Set();
 for(const raw of rows){
  // Reuse the established founder-only receipt schema and outcome validation.
  const row=projectFounderNotificationHistory([raw],{limit:1}).records[0];
  if(seenReceipts.has(row.receiptId)||seenEvents.has(row.eventId))throw Error('Duplicate notification receipt');
  seenReceipts.add(row.receiptId);seenEvents.add(row.eventId);
  const day=row.createdAt.slice(0,10),bucket=buckets.find(b=>day>=b.startDate&&day<b.endDate);
  if(!bucket)throw Error('Receipt outside reporting window');
  increment(bucket,row);increment(total,row);
 }
 return Object.freeze({startDate,endDate,period,timeZone:window.timeZone,buckets:Object.freeze(buckets.map(freezeBucket)),totals:freezeBucket(total),scope:'Receipt reservation cohorts with current recorded outcomes. Not delivery events, read confirmations or security incident counts.',deliveryEnabled:false,retryEnabled:false,mutationEnabled:false});
}
