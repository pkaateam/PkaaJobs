// Aggregate-only financial review presentation. No bank references, identities, settlement certification or writes.
const statuses=['pending','paid','failed','refunded'];
const count=v=>Number.isSafeInteger(v)&&v>=0&&v<=10000;
const amount=v=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,15})\.\d{2}$/.test(v);
export function formatFounderFinancialSummary(snapshot){
 if(snapshot?.complete!==true)throw Error('Incomplete financial evidence');
 const r=snapshot.report,f=r?.financial,w=r?.reviewWorkload;
 if(r?.paymentActionsEnabled!==false||!count(f?.recordCount)||!Array.isArray(f.currencies)||f.currencies.length>2||!w||!['matchedRecords','recordsWithDiscrepancies','unmatchedStatementRows'].every(k=>count(w[k]))||w.matchedRecords+w.recordsWithDiscrepancies!==f.recordCount||w.hasDiscrepancies!==(w.recordsWithDiscrepancies>0||w.unmatchedStatementRows>0))throw Error('Invalid financial evidence');
 const seen=new Set(),lines=['PkaaJobs | Financial review','Recorded payments: '+f.recordCount];let total=0;
 for(const c of f.currencies){
  if(!['USD','KHR'].includes(c?.currency)||seen.has(c.currency)||!c.statuses||typeof c.statuses!=='object'||Object.keys(c.statuses).length!==4)throw Error('Invalid currency summary');
  seen.add(c.currency);let subtotal=0;const entries=[];
  for(const k of statuses){
   const m=c.statuses[k];if(!Object.hasOwn(c.statuses,k)||!count(m?.count)||!amount(m.recordedAmount)||m.count===0&&m.recordedAmount!=='0.00')throw Error('Invalid recorded metric');
   subtotal+=m.count;entries.push(k+': '+m.count+' / '+m.recordedAmount);
  }
  if(subtotal===0)throw Error('Empty currency summary');
  total+=subtotal;lines.push(c.currency+' | '+entries.join(' · '));
 }
 if(total!==f.recordCount)throw Error('Inconsistent financial counts');
 lines.push('Matched records (review evidence): '+w.matchedRecords,'Records requiring review: '+w.recordsWithDiscrepancies,'Unmatched statement rows: '+w.unmatchedStatementRows,w.hasDiscrepancies?'Manual discrepancy review required.':'No discrepancies in supplied review snapshot.','Review only. Recorded amounts are not verified settlement, cash flow or recognized revenue.');
 return lines.join('\n');
}
