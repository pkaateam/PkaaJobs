// Review-only transaction reconciliation. Never updates payment status or activates services.
// Statements must be acquired and verified separately by authorized operators.
// A matching row is evidence for review, not proof of settlement.
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const REF=/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/;
const PROVIDER=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const MONEY=/^(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/;
const currencies=new Set(['USD','KHR']);
const recordStates=new Set(['pending','paid','failed','refunded']);
const statementStates=new Set(['settled','pending','failed','refunded']);
function units(value){
 if(typeof value!=='string'||!MONEY.test(value)||!/[1-9]/.test(value))throw Error('Invalid reconciliation amount');
 const [whole,fraction='']=value.split('.');
 return BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
}
function key(row){
 if(typeof row?.provider!=='string'||!PROVIDER.test(row.provider)||typeof row.reference!=='string'||!REF.test(row.reference))throw Error('Invalid provider reference');
 return JSON.stringify([row.provider,row.reference]);
}
export function reviewPaymentReconciliation(records,statements,{complete=false}={}){
 if(complete!==true||!Array.isArray(records)||!Array.isArray(statements)||records.length>10000||statements.length>10000)throw Error('Complete bounded review scope required');
 const ids=new Set(),recordGroups=new Map(),statementGroups=new Map();
 const group=(map,k,value)=>{if(!map.has(k))map.set(k,[]);map.get(k).push(value);};
 for(const row of records){
  if(!row||typeof row.id!=='string'||!ID.test(row.id)||ids.has(row.id)||!currencies.has(row.currency)||!recordStates.has(row.status))throw Error('Invalid or duplicate record identity');
  ids.add(row.id);group(recordGroups,key(row),{id:row.id,currency:row.currency,amount:units(row.amount),status:row.status});
 }
 for(const row of statements){
  if(!row||!currencies.has(row.currency)||!statementStates.has(row.status))throw Error('Invalid statement row');
  group(statementGroups,key(row),{currency:row.currency,amount:units(row.amount),status:row.status});
 }
 const results=[];let unmatchedStatementRows=0;
 for(const [k,grouped] of recordGroups){
  const matches=statementGroups.get(k)||[];
  for(const row of grouped){
   const statement=matches[0];
   const disposition=grouped.length!==1||matches.length>1?'duplicate_reference':
    matches.length===0?'missing_statement':
    statement.currency!==row.currency||statement.amount!==row.amount?'amount_or_currency_mismatch':
    row.status==='refunded'||statement.status==='refunded'?'refund_review':
    row.status==='failed'||statement.status==='failed'?'failure_review':
    statement.status!=='settled'?'settlement_pending':
    row.status==='paid'?'recorded_paid_match':'settled_pending_review';
   results.push({recordId:row.id,disposition});
  }
 }
 const dispositionCounts={duplicate_reference:0,missing_statement:0,amount_or_currency_mismatch:0,refund_review:0,failure_review:0,settlement_pending:0,recorded_paid_match:0,settled_pending_review:0};
 for(const result of results)dispositionCounts[result.disposition]++;
 let unmatchedStatementReferences=0,duplicateUnmatchedStatementReferences=0;
 for(const [k,grouped] of statementGroups)if(!recordGroups.has(k)){
  unmatchedStatementRows+=grouped.length;
  unmatchedStatementReferences++;
  if(grouped.length>1)duplicateUnmatchedStatementReferences++;
 }
 // Aggregate counts expose completeness and duplicate exceptions without returning bank references.
 const summary={recordCount:records.length,statementRowCount:statements.length,dispositionCounts,unmatchedStatementReferences,duplicateUnmatchedStatementReferences};
 return {scope:'Review only; no payment status changes, settlement certification or entitlement activation.',records:results,unmatchedStatementRows,summary,manualReviewRequired:true};
}
