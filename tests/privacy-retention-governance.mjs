import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessRetentionGovernance,retentionReviewDisposition} from '../server/proposals/privacy-retention-governance.mjs';
const draft=JSON.parse(readFileSync(new URL('../docs/privacy-retention-governance.json',import.meta.url),'utf8'));
const original=JSON.stringify(draft);
const report=assessRetentionGovernance(draft);
assert.equal(report.categoryCount,12);
assert.equal(report.completeDraftCategories,0);
assert.equal(report.retentionApproved,false);
assert.equal(report.deletionEnabled,false);
assert.equal(report.releaseReady,false);
assert.equal(report.requiredApprovals.length,4);
for(const row of report.categories){
 assert.deepEqual(row.missing,['retention-duration','retention-trigger','legal-basis-evidence']);
 assert.equal(row.holdReviewRequired,true);
 assert.equal(row.disposition,'manual-review-only');
}
const proposed=structuredClone(draft);
for(const row of proposed.categories){row.retentionDays=30;row.triggerRef='TEST-TRIGGER';row.legalBasisRef='TEST-LEGAL';}
const filled=assessRetentionGovernance(proposed);
assert.equal(filled.completeDraftCategories,12);
assert.equal(filled.releaseReady,false);
assert.equal(filled.retentionApproved,false);
assert.equal(filled.deletionEnabled,false);
assert.ok(!JSON.stringify(filled).includes('TEST-LEGAL'));
for(const [holdStatus,dependencyStatus,reason] of [['active','reviewed','legal-hold-active'],['unknown','reviewed','legal-hold-unverified'],['none-confirmed','unknown','dependencies-unverified'],['none-confirmed','unresolved','dependencies-unverified'],['none-confirmed','reviewed','policy-not-approved']]){
 const d=retentionReviewDisposition(proposed,{holdStatus,dependencyStatus});
 assert.deepEqual(d,{allowed:false,deletionEnabled:false,retentionApproved:false,reason});
}
for(const mutate of [
 x=>x.deletionEnabled=true,x=>x.retentionApproved=true,x=>x.status='approved',x=>x.founderApprovalRef='FAKE',x=>x.legalReviewRef='FAKE',
 x=>x.categories.pop(),x=>x.categories[1]=structuredClone(x.categories[0]),x=>x.categories[0].category='unknown',
 x=>x.categories[0].holdReviewRequired=false,x=>x.categories[0].disposition='delete',x=>x.categories[0].retentionDays=0,
 x=>x.categories[0].retentionDays=36501,x=>x.categories[0].retentionDays=1.5,x=>x.categories[0].legalBasisRef='https://invalid.example',
 x=>x.categories[0].personalData='unexpected',x=>x.extra=true
]){
 const candidate=structuredClone(draft);mutate(candidate);
 assert.throws(()=>assessRetentionGovernance(candidate));
}
assert.throws(()=>retentionReviewDisposition(draft,{holdStatus:'cleared'}));
assert.equal(JSON.stringify(draft),original);
console.log('PASS 12-category retention governance: strict draft schema, mandatory hold review, missing evidence, no automatic approval or deletion');
