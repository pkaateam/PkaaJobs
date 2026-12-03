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
