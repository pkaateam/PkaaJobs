import assert from 'node:assert/strict';
import {reviewPaymentReconciliation as review} from '../server/proposals/payment-reconciliation.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const r=(n,reference,amount='12.50',status='pending',provider='fixture-a',currency='USD')=>({id:id(n),reference,amount,status,provider,currency});
const s=(reference,amount='12.5',status='settled',provider='fixture-a',currency='USD')=>({reference,amount,status,provider,currency});
const opts={complete:true};
const records=[r(1,'A'),r(2,'B','12.50','paid'),r(3,'C'),r(4,'D'),r(5,'E'),r(6,'E'),r(7,'F'),r(8,'G'),r(9,'H','12.50','refunded'),r(10,'I','12.50','failed'),r(11,'A','12.50','pending','fixture-b')];
const statements=[s('A'),s('B'),s('D','12.51'),s('E'),s('F'),s('F'),s('G','12.50','pending'),s('H','12.50','refunded'),s('I','12.50','failed'),s('A','12.50','settled','fixture-b','KHR'),s('unknown')];
const result=review(records,statements,opts);
assert.deepEqual(result.records.map(x=>x.disposition),['settled_pending_review','recorded_paid_match','missing_statement','amount_or_currency_mismatch','duplicate_reference','duplicate_reference','duplicate_reference','settlement_pending','refund_review','failure_review','amount_or_currency_mismatch']);
assert.equal(result.unmatchedStatementRows,1);
assert.equal(result.manualReviewRequired,true);
assert.deepEqual(Object.keys(result.records[0]),['recordId','disposition']);
assert.match(result.scope,/no payment status changes/);
assert.equal(review([r(1,'Case')],[s('case')],opts).records[0].disposition,'missing_statement');
assert.equal(review([r(1,'exact','0.10')],[s('exact','0.1')],opts).records[0].disposition,'settled_pending_review');
assert.equal(review([],[],opts).records.length,0);
for(const invalid of [r(1,'bad ref'),r(1,'bad','0'),r(1,'bad','1.001'),r(1,'bad',1),r(1,'bad','-2'),r(1,'bad','1','unknown'),r(1,'bad','1','paid','UPPER'),r(1,'bad','1','paid','fixture-a','EUR')])assert.throws(()=>review([invalid],[],opts));
assert.throws(()=>review([r(1,'A'),r(1,'B')],[],opts));
assert.throws(()=>review([], [s('A','12.50','unknown')],opts));
assert.throws(()=>review(records,statements));
assert.throws(()=>review(records,statements,{complete:false}));
assert.throws(()=>review(Array(10001).fill(r(1,'A')),[],opts));

const summary=review([r(1,'A'),r(2,'B','12.50','paid')],[s('A'),s('B'),s('orphan'),s('orphan'),s('orphan','12.50','settled','fixture-b')],opts);
assert.deepEqual(summary.summary,{
 recordCount:2,statementRowCount:5,
 dispositionCounts:{duplicate_reference:0,missing_statement:0,amount_or_currency_mismatch:0,refund_review:0,failure_review:0,settlement_pending:0,recorded_paid_match:1,settled_pending_review:1},
 unmatchedStatementReferences:2,duplicateUnmatchedStatementReferences:1
});
assert.equal(summary.unmatchedStatementRows,3);
assert.equal(summary.manualReviewRequired,true);
assert.equal(Object.values(result.summary.dispositionCounts).reduce((a,b)=>a+b,0),records.length);
assert.equal(result.summary.dispositionCounts.duplicate_reference,3);
assert.equal(result.summary.statementRowCount,statements.length);
assert.equal(review([],[],opts).summary.recordCount,0);
assert.equal(review([],[],opts).summary.duplicateUnmatchedStatementReferences,0);
assert.equal(JSON.stringify(summary).includes('orphan'),false);
assert.equal(JSON.stringify(summary).includes('fixture-b'),false);

console.log('PASS review-only reconciliation, exact amounts, currency and provider isolation, duplicate references, unmatched records and manual-review gate');
