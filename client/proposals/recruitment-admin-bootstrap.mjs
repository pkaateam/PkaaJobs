// Explicit host composition. Caller must provide distinct roots and sync every auth/locale change.
import {startVacancyImportAdmin} from './vacancy-import-admin-view.mjs';
import {startVacancyMarket} from './vacancy-market-view.mjs';
import {startVacancyCsvWorkspace} from './vacancy-csv-workspace.mjs';
import {startVacancySourceAdmin} from './vacancy-source-admin-view.mjs';
import {startVacancyFeedAdmin} from './vacancy-feed-admin-view.mjs';
import {startVacancySyncHistory} from './vacancy-sync-history-view.mjs';
import {startVacancySyncAttempts} from './vacancy-sync-attempt-view.mjs';
import {startVacancySourceHealth} from './vacancy-source-health-view.mjs';
import {startVacancyScheduleDirectory} from './vacancy-schedule-directory-view.mjs';
import {startVacancyScheduledExecutions} from './vacancy-scheduled-execution-history-view.mjs';
import {startVacancySchedulerHistory} from './vacancy-scheduler-history-view.mjs';
import {startVacancySchedulerReconciliation} from './vacancy-scheduler-reconciliation-view.mjs';
export function startRecruitmentAdmin({enabled=false,features={},importRoot,marketRoot,csvRoot,sourceRoot,sourceActions={},feedRoot,feedActions={},historyRoot,attemptRoot,allowAttemptRecovery=false,healthRoot,allowHealthExport=false,scheduleRoot,allowScheduleChange=false,allowScheduleReceipt=false,allowScheduleHistory=false,persistentScheduleRecovery=false,scheduledExecutionsRoot,allowScheduledRecovery=false,schedulerActorId=null,schedulerHistoryRoot,schedulerReconciliationRoot,allowReconciliationReview=false,allowReconciliationReceipt=false,reconciliationReviewerId=null,...deps}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!features||typeof features!=='object'||Array.isArray(features)||Object.keys(features).some(k=>!['imports','market','csv','sources','feeds','feedHistory','feedAttempts','sourceHealth','schedules','scheduledExecutions','schedulerHistory','schedulerReconciliation'].includes(k)||typeof features[k]!=='boolean'))throw Error('Invalid recruitment features');
 const imports=Object.hasOwn(features,'imports')&&features.imports===true,market=Object.hasOwn(features,'market')&&features.market===true;
 const csv=Object.hasOwn(features,'csv')&&features.csv===true;
 const sources=Object.hasOwn(features,'sources')&&features.sources===true;
 const feeds=Object.hasOwn(features,'feeds')&&features.feeds===true;
 const feedHistory=Object.hasOwn(features,'feedHistory')&&features.feedHistory===true;
 const feedAttempts=Object.hasOwn(features,'feedAttempts')&&features.feedAttempts===true;
 const sourceHealth=Object.hasOwn(features,'sourceHealth')&&features.sourceHealth===true;
 const schedules=Object.hasOwn(features,'schedules')&&features.schedules===true;
 const executions=Object.hasOwn(features,'scheduledExecutions')&&features.scheduledExecutions===true;
 const schedulerHistory=Object.hasOwn(features,'schedulerHistory')&&features.schedulerHistory===true;
 const reconciliation=Object.hasOwn(features,'schedulerReconciliation')&&features.schedulerReconciliation===true;
 const roots=[...(imports?[importRoot]:[]),...(market?[marketRoot]:[]),...(csv?[csvRoot]:[]),...(sources?[sourceRoot]:[]),...(feeds?[feedRoot]:[]),...(feedHistory?[historyRoot]:[]),...(feedAttempts?[attemptRoot]:[]),...(sourceHealth?[healthRoot]:[]),...(schedules?[scheduleRoot]:[]),...(executions?[scheduledExecutionsRoot]:[]),...(schedulerHistory?[schedulerHistoryRoot]:[]),...(reconciliation?[schedulerReconciliationRoot]:[])];
 if(roots.some(r=>!r)||new Set(roots).size!==roots.length)throw Error('Distinct dashboard roots required');
 const views=[];
 try{
  if(imports)views.push(startVacancyImportAdmin({...deps,enabled:true,root:importRoot}));
  if(market)views.push(startVacancyMarket({...deps,enabled:true,root:marketRoot}));
  if(csv)views.push(startVacancyCsvWorkspace({...deps,enabled:true,root:csvRoot}));
  if(sources)views.push(startVacancySourceAdmin({...deps,enabled:true,root:sourceRoot,allowRegister:sourceActions.register===true,allowEnable:sourceActions.enable===true,allowDisable:sourceActions.disable===true,allowRenewal:sourceActions.renew===true,allowRenewalAudit:sourceActions.renewalAudit===true,allowRenewalHistory:sourceActions.renewalHistory===true,allowRenewalExport:sourceActions.renewalExport===true,persistentRenewalRecovery:sourceActions.persistentRenewalRecovery===true}));
  if(feeds)views.push(startVacancyFeedAdmin({...deps,enabled:true,root:feedRoot,allowRegister:feedActions.register===true,allowEnable:feedActions.enable===true,allowDisable:feedActions.disable===true,allowSync:feedActions.sync===true,allowReceipt:feedActions.receipt===true,allowRecovery:feedActions.recovery===true}));
  if(feedHistory)views.push(startVacancySyncHistory({...deps,enabled:true,root:historyRoot}));
  if(feedAttempts)views.push(startVacancySyncAttempts({...deps,enabled:true,root:attemptRoot,allowRecovery:allowAttemptRecovery===true}));
  if(sourceHealth)views.push(startVacancySourceHealth({...deps,enabled:true,root:healthRoot,allowExport:allowHealthExport===true}));
  if(schedules)views.push(startVacancyScheduleDirectory({...deps,enabled:true,root:scheduleRoot,allowChange:allowScheduleChange===true,allowReceipt:allowScheduleReceipt===true,allowHistory:allowScheduleHistory===true,persistentRecovery:persistentScheduleRecovery===true}));
  if(executions)views.push(startVacancyScheduledExecutions({...deps,enabled:true,root:scheduledExecutionsRoot,allowRecovery:allowScheduledRecovery===true,schedulerActorId}));
  if(schedulerHistory)views.push(startVacancySchedulerHistory({...deps,enabled:true,root:schedulerHistoryRoot}));
  if(reconciliation)views.push(startVacancySchedulerReconciliation({...deps,enabled:true,root:schedulerReconciliationRoot,reviewerId:reconciliationReviewerId,allowReview:allowReconciliationReview===true&&allowReconciliationReceipt===true,allowReceipt:allowReconciliationReceipt===true}));
 }catch(e){for(const view of views)view.destroy();throw e;}
 let dead=false;
 return Object.freeze({sync:()=>!dead&&views.map(v=>v.sync()).some(Boolean),destroy:()=>{if(dead)return;dead=true;for(const v of views)v.destroy();}});
}
