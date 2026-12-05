// Inactive recruitment administration router. Explicit feature gates, no publishing.
import {createIntegratedVacancyImportAdmin} from './vacancy-import-admin-http.mjs';
import {createIntegratedVacancyMarket} from './vacancy-market-http.mjs';
import {createIntegratedVacancyImportReview} from './vacancy-import-review-http.mjs';
import {createIntegratedVacancyBatchReceipt} from './vacancy-batch-receipt-http.mjs';
import {createIntegratedVacancySourceDirectory} from './vacancy-source-directory-http.mjs';
import {createIntegratedVacancySourceMutation} from './vacancy-source-mutation-http.mjs';
import {createIntegratedVacancyFeedAdmin} from './vacancy-feed-admin-http.mjs';
import {createIntegratedVacancySyncHistory} from './vacancy-sync-history-http.mjs';
import {createIntegratedVacancySyncRecovery} from './vacancy-sync-recovery-http.mjs';
import {createIntegratedVacancySyncAttemptDirectory} from './vacancy-sync-attempt-directory-http.mjs';
import {createIntegratedVacancySourceHealth} from './vacancy-source-health-http.mjs';
import {createIntegratedVacancySourceRenewal} from './vacancy-source-renewal-http.mjs';
import {createIntegratedVacancyRenewalAudit} from './vacancy-renewal-audit-http.mjs';
import {createIntegratedVacancyScheduleChange} from './vacancy-schedule-http.mjs';
import {createIntegratedVacancyScheduleDirectory} from './vacancy-schedule-directory-http.mjs';
import {createIntegratedVacancyScheduleReceipt} from './vacancy-schedule-receipt-http.mjs';
import {createIntegratedVacancyScheduleHistory} from './vacancy-schedule-history-http.mjs';
import {createIntegratedScheduledExecutionHistory} from './vacancy-scheduled-execution-history-http.mjs';
import {createIntegratedScheduledRecovery} from './vacancy-scheduled-recovery-http.mjs';
import {createIntegratedSchedulerHistory} from './vacancy-scheduler-history-http.mjs';
import {createIntegratedReconciliationReview} from './vacancy-scheduler-reconciliation-review-http.mjs';
const routes=new Map([
 ['/vacancy-import/history','history'],
 ['/vacancy-import/decisions','decisions'],
 ['/vacancy-import/batches','batches'],
 ['/vacancy-import/review-plan','plan'],
 ['/vacancy-import/market-intelligence','market'],
 ['/vacancy-import/batch-receipt','receipt'],
 ['/vacancy-import/sources','sources'],
 ['/vacancy-import/source-mutations','sourceMutation'],
 ['/vacancy-import/feed-configuration','feedAdmin'],
 ['/vacancy-import/synchronize','feedSync'],
 ['/vacancy-import/sync-receipt','feedReceipt'],
 ['/vacancy-import/sync-history','feedHistory'],
 ['/vacancy-import/sync-recovery','feedRecovery'],
 ['/vacancy-import/sync-attempts','feedAttempts'],
 ['/vacancy-import/source-health','sourceHealth'],
 ['/vacancy-import/source-renewal','sourceRenewal'],
 ['/vacancy-import/renewal-audit','renewalAudit'],
 ['/vacancy-import/schedule-change','scheduleChange'],
 ['/vacancy-import/schedules','scheduleDirectory'],
 ['/vacancy-import/schedule-receipt','scheduleReceipt'],
 ['/vacancy-import/schedule-history','scheduleHistory'],
 ['/vacancy-import/scheduled-executions','scheduledExecutions'],
 ['/vacancy-import/scheduled-recovery','scheduledRecovery'],
 ['/vacancy-import/scheduler-history','schedulerHistory'],
 ['/vacancy-import/scheduler-reconciliation-review','schedulerReconciliationReview'],
 ['/vacancy-import/scheduler-reconciliation-receipt','schedulerReconciliationReceipt']
]);
const reply=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
export function createRecruitmentAdminRouter({enabled=false,features={},origin,connect,verifyCredential,now=Date.now,loadContext,verifyPermission,schedulerActorId=null,reconciliationReviewerId=null,supervisorId=null,supervisorPublicKey=null,loadSupervisorAttestation}={}){
 if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||!features||typeof features!=='object'||Array.isArray(features)||Object.keys(features).some(k=>!['history','decisions','batches','plan','market','receipt','sources','sourceRegister','sourceEnable','sourceDisable','feedRegister','feedEnable','feedDisable','feedSync','feedReceipt','feedHistory','feedRecovery','feedAttempts','sourceHealth','sourceRenewal','renewalAudit','scheduleChange','scheduleDirectory','scheduleReceipt','scheduleHistory','scheduledExecutions','scheduledRecovery','schedulerHistory','schedulerReconciliationReview','schedulerReconciliationReceipt'].includes(k)||typeof features[k]!=='boolean'))throw Error('Invalid recruitment configuration');
 const active=k=>enabled===true&&Object.hasOwn(features,k)&&features[k]===true;
 const deps={enabled:true,origin,connect,verifyCredential,now};
 const imports=['history','decisions','batches'].some(active)?createIntegratedVacancyImportAdmin(deps):null;
 const market=active('market')?createIntegratedVacancyMarket(deps):null;
 const receipt=active('receipt')?createIntegratedVacancyBatchReceipt(deps):null;
 const sources=active('sources')?createIntegratedVacancySourceDirectory(deps):null;
 const sourceMutation=['sourceRegister','sourceEnable','sourceDisable'].some(active)?createIntegratedVacancySourceMutation({...deps,allowRegister:active('sourceRegister'),allowEnable:active('sourceEnable'),allowDisable:active('sourceDisable'),verifyPermission}):null;
 const feedAdmin=['feedRegister','feedEnable','feedDisable','feedSync','feedReceipt'].some(active)?createIntegratedVacancyFeedAdmin({...deps,allowRegister:active('feedRegister'),allowEnable:active('feedEnable'),allowDisable:active('feedDisable'),allowSync:active('feedSync'),allowReceipt:active('feedReceipt'),verifyPermission}):null;
 const feedHistory=active('feedHistory')?createIntegratedVacancySyncHistory(deps):null;
 const feedRecovery=active('feedRecovery')?createIntegratedVacancySyncRecovery(deps):null;
 const feedAttempts=active('feedAttempts')?createIntegratedVacancySyncAttemptDirectory(deps):null;
 const sourceHealth=active('sourceHealth')?createIntegratedVacancySourceHealth(deps):null;
 const sourceRenewal=active('sourceRenewal')?createIntegratedVacancySourceRenewal({...deps,verifyPermission}):null;
 const renewalAudit=active('renewalAudit')?createIntegratedVacancyRenewalAudit(deps):null;
 const scheduleChange=active('scheduleChange')?createIntegratedVacancyScheduleChange({...deps,verifyPermission}):null;
 const scheduleDirectory=active('scheduleDirectory')?createIntegratedVacancyScheduleDirectory(deps):null;
 const scheduleReceipt=active('scheduleReceipt')?createIntegratedVacancyScheduleReceipt(deps):null;
 const scheduleHistory=active('scheduleHistory')?createIntegratedVacancyScheduleHistory(deps):null;
 const scheduledExecutions=active('scheduledExecutions')?createIntegratedScheduledExecutionHistory(deps):null;
 const scheduledRecovery=active('scheduledRecovery')?createIntegratedScheduledRecovery({...deps,schedulerActorId}):null;
 const schedulerHistory=active('schedulerHistory')?createIntegratedSchedulerHistory(deps):null;
 const reconciliation=active('schedulerReconciliationReview')||active('schedulerReconciliationReceipt')?createIntegratedReconciliationReview({...deps,allowReview:active('schedulerReconciliationReview'),allowReceipt:active('schedulerReconciliationReceipt'),reviewerId:reconciliationReviewerId,schedulerActorId,supervisorId,publicKey:supervisorPublicKey,loadAttestation:loadSupervisorAttestation}):null;
 const plan=active('plan')?createIntegratedVacancyImportReview({...deps,loadContext}):null;
 return async request=>{
  const url=new URL(request.url),feature=routes.get(url.pathname);
  if(!feature)return reply(404,{status:'not_found'});
  if(feature==='sourceMutation'?!sourceMutation:feature==='feedAdmin'?!['feedRegister','feedEnable','feedDisable'].some(active):!active(feature))return reply(503,{status:'unavailable'});
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  const handler=feature==='market'?market:feature==='plan'?plan:feature==='receipt'?receipt:feature==='sources'?sources:feature==='sourceMutation'?sourceMutation:feature==='feedHistory'?feedHistory:feature==='feedRecovery'?feedRecovery:feature==='feedAttempts'?feedAttempts:feature==='sourceHealth'?sourceHealth:feature==='sourceRenewal'?sourceRenewal:feature==='renewalAudit'?renewalAudit:feature==='scheduleChange'?scheduleChange:feature==='scheduleDirectory'?scheduleDirectory:feature==='scheduleReceipt'?scheduleReceipt:feature==='scheduleHistory'?scheduleHistory:feature==='scheduledExecutions'?scheduledExecutions:feature==='scheduledRecovery'?scheduledRecovery:feature==='schedulerHistory'?schedulerHistory:['schedulerReconciliationReview','schedulerReconciliationReceipt'].includes(feature)?reconciliation:['feedAdmin','feedSync','feedReceipt'].includes(feature)?feedAdmin:imports;
  return handler(request);
 };
}
