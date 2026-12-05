import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=source.indexOf('function parseLocalJobIntent('),end=source.indexOf('(function initNaturalLanguageSearch()',start);
assert.ok(start>=0&&end>start);
const ctx={};runInNewContext(source.slice(start,end),ctx);
const parse=q=>JSON.parse(JSON.stringify(ctx.parseLocalJobIntent(q)));
assert.deepEqual(parse('I want a part-time cashier job in Sen Sok'),{valid:true,keyword:'cashier',location:'Sen Sok',type:'Part-time'});
assert.equal(parse('Civil site engineer in Phnom Penh').keyword,'civil site engineer');
assert.equal(parse('Teacher in Banteay Meanchey').location,'Banteay Meanchey');
assert.equal(parse('Engineer in Sen Sok, Phnom Penh').location,'Sen Sok');
assert.equal(parse('工程师 金边 全职').location,'Phnom Penh');
assert.equal(parse('工程师 金边 全职').type,'Full-time');
assert.equal(parse('អ្នកលក់ ភ្នំពេញ ការងារក្រៅម៉ោង').keyword,'អ្នកលក់');
assert.equal(parse('អ្នកលក់ ភ្នំពេញ ការងារក្រៅម៉ោង').type,'Part-time');
assert.equal(parse('Phnom Penh').keyword,'');
assert.equal(parse('Full-time').keyword,'');
assert.equal(parse('International logistics').type,'');
assert.equal(parse('Research assistant').keyword,'Research assistant');
assert.equal(parse('engineer or teacher').reason,'ambiguous');
assert.equal(parse('cashier full-time or part-time').reason,'ambiguous');
assert.equal(parse('cashier in Phnom Penh or Siem Reap').reason,'ambiguous');
assert.equal(parse('').reason,'empty');
assert.equal(parse('x'.repeat(241)).reason,'length');
const init=source.slice(end,source.indexOf("\n$('year').textContent",end));
assert.doesNotMatch(init,/\b(?:innerHTML|fetch|localStorage|sessionStorage)\b/);
assert.match(init,/feedback\.textContent/);
assert.match(init,/not a connected AI model/);
// Native recruitment integration remains closed and mounts only verified admin workspaces.
const recruitmentStart=source.indexOf(' const recruitmentAdministrationReleased=false;'),recruitmentEnd=source.indexOf(' // Founder pricing remains private',recruitmentStart);
assert.ok(recruitmentStart>=0&&recruitmentEnd>recruitmentStart);
const recruitmentHost=source.slice(recruitmentStart,recruitmentEnd);
for(const gate of ['recruitmentAdministrationReleased','recruitmentImportReviewReleased','recruitmentCsvIntakeReleased','recruitmentRecoveryReleased','recruitmentSourceMutationReleased','recruitmentFeedMutationReleased','recruitmentRenewalReleased','recruitmentRenewalAuditReleased','recruitmentHealthExportReleased','recruitmentRenewalExportReleased','recruitmentScheduleDirectoryReleased','recruitmentScheduleChangeReleased','recruitmentScheduleReceiptReleased','recruitmentScheduledExecutionsReleased','recruitmentScheduledRecoveryReleased','recruitmentSchedulerHistoryReleased','recruitmentReconciliationReviewReleased','recruitmentReconciliationReceiptReleased'])assert.ok(recruitmentHost.includes('const '+gate+'=false;'));
runInNewContext(recruitmentHost,{}); // No DOM access or imports with the release gate closed.
const listeners={},rootsMade=[],panel={append:node=>rootsMade.push(node)};
let verified=true,mounted,hostOptions,syncCount=0,destroyCount=0;
const hostContext={
 $:key=>{assert.equal(key,'adminControlCenter');return panel;},
 document:{createElement:tag=>({tag,children:[],hidden:false,append(...v){this.children.push(...v);},replaceChildren(...v){this.children=v;}})},
 window:{location:{origin:'https://fixture.invalid'},addEventListener:(name,fn)=>{listeners[name]=fn;}},
 businessAdminSession:()=>({owner:'fixture',generation:1,verifiedAdmin:verified,accessToken:'fixture.token.value'}),
 ensureSession:async()=>{},locale:'en',
 mountFixture:async()=>({startRecruitmentAdmin:opts=>{hostOptions=opts;mounted={sync:()=>{syncCount++;},destroy:()=>{destroyCount++;}};return mounted;}})
};
runInNewContext(recruitmentHost.replace('const recruitmentAdministrationReleased=false;','const recruitmentAdministrationReleased=true;').replace("import('./client/proposals/recruitment-admin-bootstrap.mjs')","mountFixture()"),hostContext);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(rootsMade.length,1);assert.equal(rootsMade[0].children.length,12);assert.equal(rootsMade[0].hidden,false);
assert.equal(hostOptions.features.imports,false);assert.equal(hostOptions.features.csv,false);assert.equal(hostOptions.features.feedAttempts,true);assert.equal(hostOptions.features.sourceHealth,true);assert.equal(hostOptions.healthRoot.id,'adminRecruitment-sourceHealth');assert.equal(new Set(rootsMade[0].children.map(n=>n.id)).size,12);
assert.ok(Object.values(hostOptions.sourceActions).every(v=>v===false));assert.ok(Object.values(hostOptions.feedActions).every(v=>v===false));assert.equal(hostOptions.allowAttemptRecovery,false);
assert.equal(hostOptions.allowHealthExport,false);
assert.equal(hostOptions.features.schedules,false);assert.equal(hostOptions.scheduleRoot.id,'adminRecruitment-schedules');assert.equal(hostOptions.allowScheduleChange,false);assert.equal(hostOptions.allowScheduleReceipt,false);assert.equal(hostOptions.persistentScheduleRecovery,false);
assert.equal(hostOptions.features.schedulerHistory,false);assert.equal(hostOptions.schedulerHistoryRoot.id,'adminRecruitment-schedulerHistory');
assert.equal(hostOptions.allowScheduledRecovery,false);assert.equal(hostOptions.schedulerActorId,null);
assert.equal(hostOptions.features.scheduledExecutions,false);assert.equal(hostOptions.scheduledExecutionsRoot.id,'adminRecruitment-scheduledExecutions');
for(const key of ['renew','renewalAudit','renewalHistory','renewalExport','persistentRenewalRecovery'])assert.equal(hostOptions.sourceActions[key],false);
assert.equal(hostOptions.getSession().verifiedAdmin,true);
 // A renewal write requires both gates; audit-only never enables renewal.
 for(const [renew,audit,exporting] of [false,true].flatMap(renew=>[false,true].flatMap(audit=>[false,true].map(exporting=>[renew,audit,exporting])))){
   const configured=recruitmentHost.replace('const recruitmentAdministrationReleased=false;','const recruitmentAdministrationReleased=true;')
     .replace('const recruitmentRenewalReleased=false;','const recruitmentRenewalReleased='+renew+';')
     .replace('const recruitmentRenewalAuditReleased=false;','const recruitmentRenewalAuditReleased='+audit+';')
     .replace('const recruitmentRenewalExportReleased=false;','const recruitmentRenewalExportReleased='+exporting+';')
     .replace("import('./client/proposals/recruitment-admin-bootstrap.mjs')","mountFixture()");
   let captured;
   runInNewContext(configured,{...hostContext,window:{location:{origin:'https://fixture.invalid'},addEventListener:()=>{}},mountFixture:async()=>({startRecruitmentAdmin:opts=>{captured=opts;return {sync:()=>{},destroy:()=>{}};}})});
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(captured.sourceActions.renew,renew&&audit);
   assert.equal(captured.sourceActions.renewalAudit,audit);
   assert.equal(captured.sourceActions.renewalHistory,audit);
   assert.equal(captured.sourceActions.renewalExport,audit&&exporting);
   assert.equal(captured.sourceActions.persistentRenewalRecovery,audit);
   assert.equal(captured.allowHealthExport,false);
 }

// The native schedule mutation gate requires directory and durable receipt recovery.
for(const [directory,change,receipt] of [false,true].flatMap(d=>[false,true].flatMap(c=>[false,true].map(r=>[d,c,r])))){
 const configured=recruitmentHost.replace('const recruitmentAdministrationReleased=false;','const recruitmentAdministrationReleased=true;')
   .replace('const recruitmentScheduleDirectoryReleased=false;','const recruitmentScheduleDirectoryReleased='+directory+';')
   .replace('const recruitmentScheduleChangeReleased=false;','const recruitmentScheduleChangeReleased='+change+';')
   .replace('const recruitmentScheduleReceiptReleased=false;','const recruitmentScheduleReceiptReleased='+receipt+';')
   .replace("import('./client/proposals/recruitment-admin-bootstrap.mjs')","mountFixture()");
 let captured;
 runInNewContext(configured,{...hostContext,window:{location:{origin:'https://fixture.invalid'},addEventListener:()=>{}},mountFixture:async()=>({startRecruitmentAdmin:opts=>{captured=opts;return {sync:()=>{},destroy:()=>{}};}})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(captured.features.schedules,directory);
 assert.equal(captured.allowScheduleChange,directory&&change&&receipt);
 assert.equal(captured.allowScheduleReceipt,directory&&receipt);
 assert.equal(captured.persistentScheduleRecovery,directory&&receipt);
}
// Read-only monitoring can be independently reviewed without schedule writes or recovery.
const monitoringHost=recruitmentHost.replace('const recruitmentAdministrationReleased=false;','const recruitmentAdministrationReleased=true;')
 .replace('const recruitmentScheduledExecutionsReleased=false;','const recruitmentScheduledExecutionsReleased=true;')
 .replace("import('./client/proposals/recruitment-admin-bootstrap.mjs')","mountFixture()");
let monitoringOptions;
runInNewContext(monitoringHost,{...hostContext,window:{location:{origin:'https://fixture.invalid'},addEventListener:()=>{}},mountFixture:async()=>({startRecruitmentAdmin:opts=>{monitoringOptions=opts;return {sync:()=>{},destroy:()=>{}};}})});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(monitoringOptions.features.scheduledExecutions,true);
assert.equal(monitoringOptions.features.schedules,false);
assert.equal(monitoringOptions.allowScheduleChange,false);
assert.equal(monitoringOptions.allowAttemptRecovery,false);assert.equal(monitoringOptions.allowScheduledRecovery,false);
assert.equal(monitoringOptions.scheduledExecutionsRoot.id,'adminRecruitment-scheduledExecutions');
// Native recovery requires both gates and a configured scheduler identity.
for(const monitoring of [false,true])for(const recovery of [false,true])for(const scheduler of [null,'invalid','94000000-0000-4000-8000-000000000001']){
 const configured=recruitmentHost.replace('const recruitmentAdministrationReleased=false;','const recruitmentAdministrationReleased=true;')
  .replace('const recruitmentScheduledExecutionsReleased=false;','const recruitmentScheduledExecutionsReleased='+monitoring+';')
  .replace('const recruitmentScheduledRecoveryReleased=false;','const recruitmentScheduledRecoveryReleased='+recovery+';')
  .replace('const configuredRecruitmentSchedulerId=null;','const configuredRecruitmentSchedulerId='+JSON.stringify(scheduler)+';')
  .replace("import('./client/proposals/recruitment-admin-bootstrap.mjs')","mountFixture()");
 let captured;
 runInNewContext(configured,{...hostContext,window:{location:{origin:'https://fixture.invalid'},addEventListener:()=>{}},mountFixture:async()=>({startRecruitmentAdmin:opts=>{captured=opts;return {sync:()=>{},destroy:()=>{}};}})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(captured.allowScheduledRecovery,monitoring&&recovery&&scheduler==='94000000-0000-4000-8000-000000000001');
 assert.equal(captured.schedulerActorId,scheduler);
 assert.equal(captured.allowAttemptRecovery,false);
 assert.equal(captured.allowScheduleChange,false);
}
// Persistent operational monitoring is independently gated and read-only.
const operationsHost=recruitmentHost.replace('const recruitmentAdministrationReleased=false;','const recruitmentAdministrationReleased=true;')
 .replace('const recruitmentSchedulerHistoryReleased=false;','const recruitmentSchedulerHistoryReleased=true;')
 .replace("import('./client/proposals/recruitment-admin-bootstrap.mjs')","mountFixture()");
let operationsOptions;
runInNewContext(operationsHost,{...hostContext,window:{location:{origin:'https://fixture.invalid'},addEventListener:()=>{}},mountFixture:async()=>({startRecruitmentAdmin:opts=>{operationsOptions=opts;return {sync:()=>{},destroy:()=>{}};}})});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(operationsOptions.features.schedulerHistory,true);
assert.equal(operationsOptions.features.scheduledExecutions,false);
assert.equal(operationsOptions.features.schedules,false);
assert.equal(operationsOptions.allowScheduledRecovery,false);
assert.equal(operationsOptions.allowScheduleChange,false);
assert.equal(operationsOptions.allowAttemptRecovery,false);
assert.equal(operationsOptions.schedulerHistoryRoot.id,'adminRecruitment-schedulerHistory');
assert.equal(operationsOptions.schedulerActorId,null);
// Reconciliation writes require receipt recovery and a distinct configured reviewer.
const reviewerFixture='94000000-0000-4000-8000-000000000002',schedulerFixture='94000000-0000-4000-8000-000000000001';
for(const review of [false,true])for(const receipt of [false,true])for(const reviewer of [null,'invalid',schedulerFixture,reviewerFixture]){
 const configured=recruitmentHost.replace('const recruitmentAdministrationReleased=false;','const recruitmentAdministrationReleased=true;')
  .replace('const recruitmentReconciliationReviewReleased=false;','const recruitmentReconciliationReviewReleased='+review+';')
  .replace('const recruitmentReconciliationReceiptReleased=false;','const recruitmentReconciliationReceiptReleased='+receipt+';')
  .replace('const configuredRecruitmentSchedulerId=null;','const configuredRecruitmentSchedulerId='+JSON.stringify(schedulerFixture)+';')
  .replace('const configuredRecruitmentReviewerId=null;','const configuredRecruitmentReviewerId='+JSON.stringify(reviewer)+';')
  .replace("import('./client/proposals/recruitment-admin-bootstrap.mjs')","mountFixture()");
 let captured;
 runInNewContext(configured,{...hostContext,window:{location:{origin:'https://fixture.invalid'},addEventListener:()=>{}},mountFixture:async()=>({startRecruitmentAdmin:opts=>{captured=opts;return {sync:()=>{},destroy:()=>{}};}})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(captured.features.schedulerReconciliation,receipt&&reviewer===reviewerFixture);
 assert.equal(captured.allowReconciliationReview,review&&receipt&&reviewer===reviewerFixture);
 assert.equal(captured.allowReconciliationReceipt,receipt&&reviewer===reviewerFixture);
 assert.equal(captured.schedulerReconciliationRoot.id,'adminRecruitment-schedulerReconciliation');
 assert.equal(captured.reconciliationReviewerId,reviewer);
 assert.equal(captured.allowScheduledRecovery,false);
 assert.equal(captured.allowScheduleChange,false);
}
assert.equal(hostOptions.features.schedulerReconciliation,false);
assert.equal(hostOptions.allowReconciliationReview,false);
assert.equal(hostOptions.allowReconciliationReceipt,false);
listeners['pkaa-business-reset']();assert.equal(rootsMade[0].hidden,true);assert.equal(hostOptions.getSession().accessToken,undefined);
verified=false;listeners['pkaa-business-auth-change']();assert.equal(rootsMade[0].hidden,true);
verified=true;listeners['pkaa-business-auth-change']();assert.equal(rootsMade[0].hidden,false);
listeners['pkaa-auth-locale']();assert.ok(syncCount>=5);assert.equal(destroyCount,0);
console.log('PASS local multilingual search intent and ambiguous filter fixtures; no external AI calls');

// Run isolated vacancy import checks in existing regression CI.
await import('./vacancy-import-plan.mjs');

await import('./vacancy-import-review-http.mjs');

await import('./vacancy-import-store.mjs');

await import('./vacancy-import-decision-store.mjs');

await import('./vacancy-import-directory.mjs');

await import('./vacancy-import-admin-http.mjs');

await import('./vacancy-import-admin-view.mjs');

await import('./vacancy-source-store.mjs');

await import('./vacancy-feed-reader.mjs');

await import('./vacancy-sync.mjs');

await import('./vacancy-sync-receipt.mjs');

await import('./vacancy-freshness-report.mjs');

await import('./vacancy-location-coverage.mjs');

await import('./vacancy-classification.mjs');

await import('./vacancy-trend-report.mjs');

await import('./vacancy-market-http.mjs');

await import('./vacancy-market-view.mjs');

await import('./recruitment-admin-composition.mjs');

await import('./vacancy-csv-intake.mjs');

await import('./vacancy-csv-workspace.mjs');

await import('./vacancy-batch-receipt.mjs');

await import('./vacancy-source-directory.mjs');

await import('./vacancy-source-mutation-http.mjs');

await import('./vacancy-source-admin-view.mjs');

await import('./vacancy-feed-config-store.mjs');

await import('./vacancy-feed-admin-http.mjs');

await import('./vacancy-feed-admin-view.mjs');

await import('./vacancy-sync-history.mjs');

await import('./vacancy-sync-history-view.mjs');

await import('./vacancy-sync-journal.mjs');

await import('./vacancy-sync-recovery.mjs');

await import('./vacancy-sync-attempt-directory.mjs');

await import('./vacancy-sync-attempt-view.mjs');

await import('./vacancy-source-health.mjs');

await import('./vacancy-source-health-view.mjs');

await import('./vacancy-source-renewal.mjs');

await import('./vacancy-renewal-audit.mjs');

await import('./vacancy-daily-schedule-policy.mjs');

await import('./vacancy-schedule-store.mjs');

await import('./vacancy-schedule-directory.mjs');

await import('./vacancy-schedule-composition.mjs');

await import('./vacancy-schedule-history.mjs');

await import('./vacancy-schedule-history-view.mjs');

await import('./vacancy-daily-reservation.mjs');
