import assert from 'node:assert/strict';
import {compareSubscriptionPlans as guide} from '../client/proposals/subscription-guidance.mjs';
// Founder pricing fixture; not an authoritative registry or active entitlement.
const essential={
 candidate:['job-search','job-applications','job-alerts','cv-guidance','career-guidance','interview-preparation','open-to-opportunities'],
 recruiter:['job-posting','applicant-management','talent-alerts','interview-management','actively-hiring']
};
const rows=[
 ['candidate','free',[0,0,0,0],[]],
 ['candidate','plus',[49,139,269,499],['advanced-cv-guidance']],
 ['candidate','pro',[99,279,549,999],['advanced-cv-guidance','advanced-career-guidance']],
 ['candidate','max',[199,549,1099,1999],['advanced-cv-guidance','advanced-career-guidance','interview-coaching','workflow-guidance']],
 ['recruiter','free',[0,0,0,0],[]],
 ['recruiter','plus',[199,549,1099,1999],['team-collaboration']],
 ['recruiter','pro',[399,1099,2199,3999],['team-collaboration']],
 ['recruiter','business',[999,2799,5499,9999],['team-collaboration','recruitment-insights']],
 ['recruiter','enterprise',[1999,5599,10999,19999],['team-collaboration','recruitment-insights','workflow-guidance']]
];
const catalog={product:'PkaaJobs',reviewed:true,revision:'fixture-v1',currency:'USD',plans:rows.map(([role,id,values,features])=>({role,id,features:[...essential[role],...features],prices:Object.fromEntries([1,3,6,12].map((n,i)=>[n,values[i]])),customPrice:id==='enterprise'}))};
const baseline=JSON.stringify(catalog);
const run=(opts={})=>guide({catalog,role:'candidate',...opts});
for(const role of ['candidate','recruiter'])for(const period of [1,3,6,12]){
 const r=run({role,period});assert.equal(r.status,'review_only');assert.equal(r.recommendedPlan,'free');assert.equal(r.plans.length,role==='candidate'?4:5);
 for(const row of r.plans)assert.equal(row.totalCents,catalog.plans.find(p=>p.role===role&&p.id===row.id).prices[period]);
}
assert.equal(run({desiredFeatures:['cv-guidance','job-alerts','open-to-opportunities'],budgetCents:0}).recommendedPlan,'free');
assert.equal(run({role:'recruiter',desiredFeatures:['talent-alerts','actively-hiring','interview-management'],budgetCents:0}).recommendedPlan,'free');
assert.equal(run({desiredFeatures:['advanced-cv-guidance'],budgetCents:49}).recommendedPlan,'plus');
assert.equal(run({desiredFeatures:['advanced-career-guidance'],budgetCents:98}).recommendedPlan,null);
assert.deepEqual(run({desiredFeatures:['advanced-career-guidance']}).plans[0].missingFeatures,['advanced-career-guidance']);
assert.equal(run({role:'recruiter',desiredFeatures:['team-collaboration']}).recommendedPlan,'plus');
assert.equal(run({role:'recruiter',desiredFeatures:['workflow-guidance']}).recommendedPlan,null);
assert.match(run({role:'recruiter'}).plans.at(-1).message,/Custom pricing/);
assert.match(run({locale:'km'}).message,/គម្រោង/);
assert.match(run({locale:'zh-Hans'}).message,/套餐/);
assert.equal(run({role:'admin'}).status,'unavailable');
assert.equal(run({period:2}).status,'unavailable');
assert.equal(run({desiredFeatures:['talent-alerts']}).status,'unavailable');
assert.equal(run({budgetCents:-1}).status,'unavailable');
assert.equal(run({catalog:{...catalog,reviewed:false}}).status,'unavailable');
assert.equal(run({catalog:{...catalog,plans:catalog.plans.slice(1)}}).status,'unavailable');
const removedEssential=structuredClone(catalog);
removedEssential.plans[0].features=removedEssential.plans[0].features.filter(f=>f!=='job-alerts');
assert.equal(run({catalog:removedEssential}).status,'unavailable');
assert.equal(JSON.stringify(catalog),baseline);
console.log('PASS subscription guidance: nine plans, four periods, role-specific needs, lowest-cost suitable fixed plan, custom quotes, languages, reviewed-catalog requirement, no mutation');
