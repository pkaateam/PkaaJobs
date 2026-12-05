// Offline executive alert preparation. No scheduler, delivery, mutation or AI provider.
// Each source is evaluated independently. Missing evidence never means zero incidents.
import {deriveFounderSecurityIncidentInsights} from './founder-security-incident-intelligence.mjs';
import {formatFounderFinancialSummary} from './telegram-founder-financial-summary.mjs';
import {projectBusinessPerformance} from '../../client/proposals/business-performance-client.mjs';
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00.000Z'))&&new Date(v+'T00:00:00.000Z').toISOString()===v+'T00:00:00.000Z';
const validCI=s=>s&&['verified','pending'].includes(s.status)&&typeof s.revision==='string'&&/^[0-9a-f]{40}$/.test(s.revision)&&['passed','failed','pending'].every(k=>Number.isSafeInteger(s[k])&&s[k]>=0&&s[k]<=3)&&s.passed+s.failed+s.pending===3&&(s.status==='verified')===(s.passed===3);
export function prepareFounderExecutiveAlerts({enabled=false,reportDate,business,financial,development,securityEvaluation=false,security}={}, {now=Date.now}={}){
 if(enabled!==true)return Object.freeze({status:'unavailable',deliveryEnabled:false});
 if(!validDate(reportDate))throw Error('Explicit UTC report date required');
 const alerts=[],sources={business:'unavailable',financial:'unavailable',development:'unavailable'};
 const add=(code,priority,count)=>alerts.push(Object.freeze({code,priority,count}));
 let b=null,f=null,ci=null;
 try{if(business?.complete!==true)throw Error();b=projectBusinessPerformance(business.report);sources.business='available';}catch{}
 try{formatFounderFinancialSummary(financial);const w=financial.report.reviewWorkload;f=Object.freeze({recordsWithDiscrepancies:w.recordsWithDiscrepancies,unmatchedStatementRows:w.unmatchedStatementRows});sources.financial='available';}catch{}
 if(validCI(development)){ci=Object.freeze({revision:development.revision,passed:development.passed,failed:development.failed,pending:development.pending});sources.development='available';}
 if(!ci)add('development_evidence_unavailable','P0',null);
 else if(ci.failed)add('development_failure','P0',ci.failed);
 if(ci?.pending)add('development_pending','P1',ci.pending);
 if(!f)add('financial_evidence_unavailable','P1',null);
 else{
  if(f.recordsWithDiscrepancies)add('financial_records_review','P1',f.recordsWithDiscrepancies);
  if(f.unmatchedStatementRows)add('financial_statements_review','P1',f.unmatchedStatementRows);
 }
 if(!b)add('business_evidence_unavailable','P1',null);
 else{
  const review=b.recurring.currentReview;
  if(review.unreviewed)add('recurring_review_backlog','P2',review.unreviewed);
  if(review.defer)add('recurring_deferred_review','P2',review.defer);
  if(b.cancelled)add('quotation_cancellations','P2',b.cancelled);
 }
 let incidents=null,securityIncidentEvidence='not_evaluated';
 if(securityEvaluation===true){
  sources.security='unavailable';securityIncidentEvidence='unavailable';
  try{const result=deriveFounderSecurityIncidentInsights(security,{now});incidents=result.summary;sources.security='available';securityIncidentEvidence='available';for(const alert of result.alerts)alerts.push(alert);}
  catch{add('security_evidence_unavailable','P0',null);}
 }
 // Stable priority order; separate source counts may overlap.
 alerts.sort((a,b)=>a.priority.localeCompare(b.priority));
 const complete=Object.values(sources).every(s=>s==='available');
 return Object.freeze({status:complete?'prepared':'partial',reportDate,timeZone:'UTC',scope:'Current recorded snapshots, not daily activity or security clearance.',sources:Object.freeze(sources),alerts:Object.freeze(alerts),development:ci,business:b?Object.freeze({requestCount:b.requestCount,distinctRequestingCompanies:b.distinctRequestingCompanies,openQuotations:b.awaitingReview,cancelled:b.cancelled}):null,financial:f,securityIncidentEvidence,...(securityEvaluation===true?{incidents}:{}),deliveryEnabled:false,automatedActionsEnabled:false,productionReleaseAuthorized:false});
}

const reportLabels={
 en:{title:'PkaaJobs | Executive report',prepared:'All three reporting sources available',partial:'Partial evidence',none:'No alerts in supplied evidence',security:'Security incidents not evaluated.',note:'Current snapshots, not daily activity. Review only; no release or delivery authorization.',sources:'Evidence',business:'Business',financial:'Financial',development:'Development',available:'available',unavailable:'unavailable',development_evidence_unavailable:'Development evidence unavailable',development_failure:'Failed workflows',development_pending:'Pending workflows',financial_evidence_unavailable:'Financial evidence unavailable',financial_records_review:'Financial records requiring review',financial_statements_review:'Unmatched statement rows',business_evidence_unavailable:'Business evidence unavailable',recurring_review_backlog:'Unreviewed recurring quotations',recurring_deferred_review:'Deferred recurring reviews',quotation_cancellations:'Cancelled quotations'},
 km:{title:'PkaaJobs | របាយការណ៍ស្ថាបនិក',prepared:'មានទិន្នន័យប្រភពទាំងបី',partial:'ទិន្នន័យមិនពេញលេញ',none:'មិនមានការជូនដំណឹងក្នុងទិន្នន័យដែលបានផ្តល់',security:'មិនទាន់វាយតម្លៃឧបទ្ទវហេតុសុវត្ថិភាព។',note:'ទិន្នន័យបច្ចុប្បន្ន មិនមែនសកម្មភាពប្រចាំថ្ងៃ។ សម្រាប់ពិនិត្យប៉ុណ្ណោះ មិនអនុញ្ញាតឱ្យចេញផ្សាយ ឬផ្ញើដោយស្វ័យប្រវត្តិ។',sources:'ប្រភពទិន្នន័យ',business:'អាជីវកម្ម',financial:'ហិរញ្ញវត្ថុ',development:'ការអភិវឌ្ឍ',available:'មាន',unavailable:'មិនមាន',development_evidence_unavailable:'មិនមានទិន្នន័យផ្ទៀងផ្ទាត់',development_failure:'ការផ្ទៀងផ្ទាត់បរាជ័យ',development_pending:'ការផ្ទៀងផ្ទាត់មិនទាន់បញ្ចប់',financial_evidence_unavailable:'មិនមានទិន្នន័យហិរញ្ញវត្ថុ',financial_records_review:'កំណត់ត្រាហិរញ្ញវត្ថុត្រូវពិនិត្យ',financial_statements_review:'របាយការណ៍មិនត្រូវគ្នា',business_evidence_unavailable:'មិនមានទិន្នន័យអាជីវកម្ម',recurring_review_backlog:'សម្រង់តម្លៃប្រចាំកាលមិនទាន់ពិនិត្យ',recurring_deferred_review:'ការពិនិត្យដែលបានពន្យារ',quotation_cancellations:'សម្រង់តម្លៃដែលបានលុបចោល'},
 zh:{title:'PkaaJobs | 创始人报告',prepared:'三个报告来源均可用',partial:'部分证据',none:'所提供证据中无提醒',security:'尚未评估安全事件。',note:'当前快照，并非每日活动。仅供审核，不授权发布或自动发送。',sources:'证据来源',business:'业务',financial:'财务',development:'开发',available:'可用',unavailable:'不可用',development_evidence_unavailable:'开发验证证据不可用',development_failure:'失败的工作流',development_pending:'待完成的工作流',financial_evidence_unavailable:'财务证据不可用',financial_records_review:'待审核财务记录',financial_statements_review:'未匹配账单记录',business_evidence_unavailable:'业务证据不可用',recurring_review_backlog:'未审核周期性报价',recurring_deferred_review:'暂缓的周期性审核',quotation_cancellations:'已取消报价'}
};
const securityLabels={
 en:{prepared:'All four reporting sources available',security:'Incident register',snapshot:'Incident snapshot (UTC)',total:'Recorded incidents',active:'Active incidents',caveat:'Recorded incidents are not confirmed breaches or security clearance.',unavailable:'Security incident evidence unavailable; status unknown.',security_evidence_unavailable:'Security incident evidence unavailable',active_critical_review:'Active critical incidents',active_high_review:'Active high incidents',other_active_review:'Other active incidents',recent_record_review:'Incidents recorded in last 24h'},
 km:{prepared:'មានទិន្នន័យប្រភពទាំងបួន',security:'បញ្ជីហេតុការណ៍សុវត្ថិភាព',snapshot:'ពេលវេលាទិន្នន័យ (UTC)',total:'ហេតុការណ៍ដែលបានកត់ត្រា',active:'ហេតុការណ៍សកម្ម',caveat:'កំណត់ត្រាមិនមែនជាការបញ្ជាក់ការរំលោភ ឬការធានាសុវត្ថិភាពទេ។',unavailable:'មិនមានទិន្នន័យហេតុការណ៍សុវត្ថិភាព។',security_evidence_unavailable:'មិនមានទិន្នន័យហេតុការណ៍សុវត្ថិភាព',active_critical_review:'ហេតុការណ៍ធ្ងន់ធ្ងរសកម្ម',active_high_review:'ហេតុការណ៍កម្រិតខ្ពស់សកម្ម',other_active_review:'ហេតុការណ៍សកម្មផ្សេងទៀត',recent_record_review:'ហេតុការណ៍កត់ត្រាក្នុង ២៤ ម៉ោង'},
 zh:{prepared:'四个报告来源均可用',security:'安全事件登记',snapshot:'事件快照 (UTC)',total:'已记录事件',active:'未解决事件',caveat:'登记事件不代表已确认泄露或安全许可。',unavailable:'安全事件证据不可用，状态未知。',security_evidence_unavailable:'安全事件证据不可用',active_critical_review:'未解决严重事件',active_high_review:'未解决高危事件',other_active_review:'其他未解决事件',recent_record_review:'过去24小时记录的事件'}
};
export function formatFounderExecutiveReport(input,{locale='en',now=Date.now}={}){
 // Recompute from source evidence, never accept caller-provided alert text or priority.
 const r=prepareFounderExecutiveAlerts(input,{now});
 if(r.status==='unavailable')throw Error('Executive report unavailable');
 const l=Object.hasOwn(reportLabels,locale)?reportLabels[locale]:reportLabels.en;
 const sl=securityLabels[Object.hasOwn(securityLabels,locale)?locale:'en'];
 const evaluated=Object.hasOwn(r.sources,'security');
 const lines=[l.title+' | '+r.reportDate+' UTC',evaluated&&r.status==='prepared'?sl.prepared:l[r.status],l.sources+': '+['development','financial','business',...(evaluated?['security']:[])].map(k=>(k==='security'?sl.security:l[k])+' '+l[r.sources[k]]).join(' · ')];
 if(r.development)lines.push('CI: '+r.development.passed+'/3 · '+r.development.revision);
 for(const a of r.alerts)lines.push(a.priority+' | '+(sl[a.code]??l[a.code])+(a.count===null?'':': '+a.count));
 if(!r.alerts.length)lines.push(l.none);
 if(r.incidents)lines.push(sl.snapshot+': '+r.incidents.asOf,sl.total+': '+r.incidents.total+' · '+sl.active+': '+r.incidents.active,sl.caveat);
 else lines.push(evaluated?sl.unavailable:l.security);
 lines.push(l.note);
 return lines.join('\n');
}
