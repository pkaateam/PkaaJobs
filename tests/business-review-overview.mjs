import assert from 'node:assert/strict';
import {buildBusinessReview as overview,exportBusinessReviewCsv as csv} from '../server/proposals/business-review-overview.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor={id:id(1),verified:true,active:true,role:'admin'};
const records=[{id:id(2),provider:'fixture-a',reference:'PRIVATE-REF',currency:'USD',amount:'0.10',status:'paid',payer_id:'PRIVATE-PAYER',note:'=FORMULA()'},{id:id(3),provider:'fixture-a',reference:'PRIVATE-REF2',currency:'USD',amount:'0.20',status:'paid'},{id:id(4),provider:'fixture-b',reference:'PRIVATE-KHR',currency:'KHR',amount:'4000',status:'pending'}];
const statements=[{provider:'fixture-a',reference:'PRIVATE-REF',currency:'USD',amount:'0.1',status:'settled'}];
const args={actor,records,statements,complete:true};
const result=overview(args);
assert.equal(result.financial.recordCount,3);assert.equal(result.financial.currencies[1].statuses.paid.recordedAmount,'0.30');
assert.equal(result.reconciliation.recordCount,3);assert.deepEqual(result.reconciliation.dispositions,{recorded_paid_match:1,missing_statement:2});
assert.equal(result.reconciliation.manualReviewRequired,true);assert.equal(result.paymentActionsEnabled,false);
assert.ok(result.services.every(p=>p.checkoutEnabled===false&&p.automaticActivation===false));
const file=csv(args);
assert.equal(file.filename,'pkaajobs-business-review.csv');assert.equal(file.contentType,'text/csv; charset=utf-8');assert.equal(file.recordCount,3);
assert.ok(file.content.includes('recorded_payment_status,USD,paid,2,0.30'));
assert.ok(file.content.includes('recorded_payment_status,KHR,pending,1,4000.00'));
assert.ok(file.content.includes('reconciliation_review,,missing_statement,2,'));
assert.ok(file.content.includes('review_only_not_settlement_or_recognized_revenue'));
for(const privateValue of ['PRIVATE','FORMULA',id(1),id(2)]){assert.ok(!file.content.includes(privateValue));assert.ok(!JSON.stringify(result).includes(privateValue));}
for(const bad of [{...args,complete:false},{...args,actor:{...actor,active:false}},{...args,actor:{...actor,role:'employer'}},{...args,records:[records[0],records[0]]}]){assert.throws(()=>overview(bad));assert.throws(()=>csv(bad));}
assert.equal(csv({...args,records:[],statements:[]}).recordCount,0);
console.log('PASS integrated business review, currency-separated totals, reconciliation counts, administrator gate and privacy-minimized CSV export');
