import assert from 'node:assert/strict';
import {prepareFounderExecutiveAlerts as prepare} from '../server/proposals/telegram-founder-executive-alerts.mjs';
import {summarizeBusinessPerformance} from '../server/proposals/business-performance-report.mjs';
import {summarizeSponsorshipRecords} from '../server/proposals/sponsorship-reporting.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const business={complete:true,report:summarizeBusinessPerformance({complete:true,quotes:[{requestId:id(1),companyId:id(2),planId:'featured-weekly',status:'quote_review'},{requestId:id(3),companyId:id(2),planId:'sponsorship-monthly',status:'cancelled'}],reviewHeads:[]})};
const financial={complete:true,report:{paymentActionsEnabled:false,financial:summarizeSponsorshipRecords([{id:id(4),currency:'USD',amount:'12.50',status:'pending'}],{complete:true}),reviewWorkload:{matchedRecords:0,recordsWithDiscrepancies:1,unmatchedStatementRows:2,hasDiscrepancies:true},privateNote:'PRIVATE'}};
const development={status:'pending',revision:'a'.repeat(40),passed:1,failed:1,pending:1,privateLog:'PRIVATE'};
const options={enabled:true,reportDate:'2026-12-05',business,financial,development};
assert.deepEqual(prepare({...options,enabled:false}),{status:'unavailable',deliveryEnabled:false});
assert.throws(()=>prepare({...options,reportDate:'2026-02-30'}));
const result=prepare(options);assert.equal(result.status,'prepared');assert.equal(result.timeZone,'UTC');
assert.deepEqual(result.alerts.map(x=>[x.code,x.priority,x.count]),[['development_failure','P0',1],['development_pending','P1',1],['financial_records_review','P1',1],['financial_statements_review','P1',2],['recurring_review_backlog','P2',1],['quotation_cancellations','P2',1]]);
assert.equal(result.securityIncidentEvidence,'not_evaluated');assert.equal(result.productionReleaseAuthorized,false);assert.equal(result.deliveryEnabled,false);assert.equal(result.automatedActionsEnabled,false);assert.ok(!JSON.stringify(result).includes('PRIVATE'));assert.ok(!JSON.stringify(result).includes(id(2)));
assert.ok(Object.isFrozen(result.alerts[0]));
const partial=prepare({...options,business:{complete:false},financial:{...financial,complete:false},development:{...development,passed:3}});
assert.equal(partial.status,'partial');assert.equal(partial.business,null);assert.equal(partial.financial,null);assert.equal(partial.development,null);
assert.deepEqual(partial.alerts.map(x=>[x.code,x.count]),[['development_evidence_unavailable',null],['financial_evidence_unavailable',null],['business_evidence_unavailable',null]]);
const clean=prepare({...options,business:{complete:true,report:summarizeBusinessPerformance({complete:true,quotes:[],reviewHeads:[]})},financial:{complete:true,report:{paymentActionsEnabled:false,financial:summarizeSponsorshipRecords([],{complete:true}),reviewWorkload:{matchedRecords:0,recordsWithDiscrepancies:0,unmatchedStatementRows:0,hasDiscrepancies:false}}},development:{status:'verified',revision:'b'.repeat(40),passed:3,failed:0,pending:0}});
assert.equal(clean.status,'prepared');assert.deepEqual(clean.alerts,[]);assert.equal(clean.securityIncidentEvidence,'not_evaluated');assert.equal(clean.productionReleaseAuthorized,false);
console.log('PASS offline founder executive alerts, priority ordering, incomplete evidence and release isolation');

{
 const clock=()=>Date.parse('2026-12-05T08:00:00Z'),security={complete:true,summary:{as_of:'2026-12-05T07:59:00Z',total:5,open:2,investigating:2,resolved:1,active_critical:1,active_high:2,created_24h:2,privateNote:'PRIVATE'}};
 const combined=prepare({...options,securityEvaluation:true,security},{now:clock});
 assert.equal(combined.status,'prepared');assert.equal(combined.sources.security,'available');assert.equal(combined.securityIncidentEvidence,'available');assert.equal(combined.incidents.active,4);
 assert.deepEqual(combined.alerts.filter(a=>a.priority==='P0').map(a=>a.code),['development_failure','active_critical_review']);
 assert.equal(combined.productionReleaseAuthorized,false);assert.equal(combined.deliveryEnabled,false);assert.doesNotMatch(JSON.stringify(combined),/PRIVATE/);
 for(const unavailable of [null,{complete:false},{...security,summary:{...security.summary,as_of:'2026-12-04T00:00:00Z'}},{...security,summary:{...security.summary,total:0}}]){
  const partial=prepare({...options,securityEvaluation:true,security:unavailable},{now:clock});assert.equal(partial.status,'partial');assert.equal(partial.sources.security,'unavailable');assert.equal(partial.incidents,null);assert.ok(partial.alerts.some(a=>a.code==='security_evidence_unavailable'&&a.count===null));
 }
 const off=prepare({...options,securityEvaluation:false,security},{now:clock});assert.equal(off.securityIncidentEvidence,'not_evaluated');assert.equal(Object.hasOwn(off.sources,'security'),false);
}
console.log('PASS executive incident evidence: optional gate, freshness, priorities and unknown status');
