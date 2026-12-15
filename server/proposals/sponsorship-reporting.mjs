// Build 061/062 review-only sponsorship reporting. No provider, database, or network access.
// Input must be a complete, authorized, bounded snapshot; decimal amounts must be lossless strings.
const STATUSES=['pending','paid','failed','refunded'];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CURRENCIES=new Set(['USD','KHR']);
function amountUnits(value){
  if(typeof value!=='string'||!/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/.test(value))throw new Error('Invalid exact decimal amount');
  const [whole,fraction='']=value.split('.');
  return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
}
function decimal(units){return (units/100n).toString()+'.'+(units%100n).toString().padStart(2,'0');}
export function summarizeSponsorshipRecords(rows,{complete=false}={}){
  if(complete!==true||!Array.isArray(rows)||rows.length>10000)throw new Error('Complete bounded snapshot required');
  const seen=new Set(),currencies=new Map();
  for(const row of rows){
    if(!row||typeof row.id!=='string'||!UUID.test(row.id)||seen.has(row.id)||!CURRENCIES.has(row.currency)||!STATUSES.includes(row.status))throw new Error('Invalid or duplicate sponsorship record');
    seen.add(row.id);
    const amount=amountUnits(row.amount);
    if(!currencies.has(row.currency))currencies.set(row.currency,Object.fromEntries(STATUSES.map(status=>[status,{count:0,units:0n}])));
    const metric=currencies.get(row.currency)[row.status];
    metric.count++;metric.units+=amount;
  }
  return {
    scope:'Recorded sponsorship status only; not bank reconciliation, cash flow, revenue recognition or proof of settlement.',
    recordCount:rows.length,
    currencies:[...currencies.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([currency,metrics])=>({
      currency,statuses:Object.fromEntries(STATUSES.map(status=>[status,{count:metrics[status].count,recordedAmount:decimal(metrics[status].units)}]))
    }))
  };
}

// Period reporting uses the record creation timestamp, not payment settlement time.
// The caller must supply complete authorized records with canonical UTC timestamps.
export function summarizeSponsorshipPeriods(rows,{complete=false,granularity='month'}={}){
 if(!['day','month','year'].includes(granularity))throw Error('Invalid reporting granularity');
 const overall=summarizeSponsorshipRecords(rows,{complete});
 const groups=new Map(),length={day:10,month:7,year:4}[granularity];
 for(const row of rows){
  const time=row.createdAt;
  if(typeof time!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:\d{3})?Z$/.test(time)||!Number.isFinite(Date.parse(time))||new Date(time).toISOString().slice(0,23)!==time.slice(0,23))throw Error('Invalid record creation timestamp');
  const period=time.slice(0,length);
  if(!groups.has(period))groups.set(period,[]);
  groups.get(period).push(row);
 }
 return {
  scope:'Recorded status grouped by UTC record creation date; not settlement, cash flow or recognized revenue.',
  granularity,timeZone:'UTC',dateBasis:'record_created_at',recordCount:overall.recordCount,
  periods:[...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([period,records])=>{
   const summary=summarizeSponsorshipRecords(records,{complete:true});
   return {period,recordCount:summary.recordCount,currencies:summary.currencies};
  }),
  paymentActionsEnabled:false
 };
}
