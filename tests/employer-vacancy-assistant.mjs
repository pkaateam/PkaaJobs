import assert from 'node:assert/strict';
import {reviewEmployerVacancyDraft} from '../server/proposals/employer-vacancy-assistant.mjs';
const ownerId='98000000-0000-4000-8000-000000000001',companyId='98000000-0000-4000-8000-000000000002';
const context={ownerId,role:'employer',companyId,verificationStatus:'verified',active:true};
const draft={title:'Senior Software Engineer',description:'Build and maintain reliable software services with a collaborative product team. Work with stakeholders to deliver secure, maintainable features and improve service quality.',responsibilities:['Design and maintain software services','Review code and document technical decisions'],requirements:['Professional software development experience','Knowledge of APIs and databases'],location:'Phnom Penh, Cambodia',employmentType:'Full-time',salaryRange:'USD 1,200–1,800'};
const run=(ctx=context,value=draft,options={enabled:true})=>reviewEmployerVacancyDraft(ctx,value,options);
const ready=run();assert.equal(ready.status,'ready_for_employer_review');assert.equal(ready.qualityScore,100);assert.equal(ready.publicationAuthorized,false);assert.equal(ready.decisionAuthority,false);
const incomplete=run(context,{...draft,title:'Job',description:'Short',responsibilities:[],requirements:[],location:'',salaryRange:null});
assert.equal(incomplete.status,'review_recommended');assert.ok(incomplete.summary.blockingItems>=4);assert.ok(incomplete.issues.some(x=>x.field==='salary'&&x.severity==='recommended'));
for(const bad of [
 {...context,role:'candidate'}, {...context,verificationStatus:'pending'}, {...context,active:false},
 {...context,companyId:'invalid'}, {...context,unexpected:true}
])assert.equal(run(bad).status,'unavailable');
assert.equal(run(context,draft,{enabled:false}).status,'unavailable');
assert.equal(run(context,{...draft,unexpected:true}).status,'unavailable');
assert.equal(run(context,{...draft,requirements:['bad\u0000input']}).status,'unavailable');
assert.equal(run(context,{...draft,description:'x'.repeat(4001)}).status,'unavailable');
assert.equal(run(context,{...draft,employmentType:'Unknown'}).status,'review_recommended');
for(const key of ['decisionAuthority','candidateRanking','automaticRejection','externalContactAuthorized','publicationAuthorized'])assert.equal(ready[key],false);
console.log('PASS P4 employer vacancy assistant: verified employer scope, strict draft validation, actionable completeness feedback, salary transparency suggestion and no publication/hiring/contact authority');
