// Fixed, aggregate-only founder presentation. No incident contents or credentials.
import {deriveFounderSecurityIncidentInsights} from './founder-security-incident-intelligence.mjs';
const labels={
 en:['PkaaJobs | Recorded security incidents','Snapshot (UTC)','Total recorded','Open','Investigating','Resolved','Active critical','Active high','Other active','Recorded in last 24h','Recorded register only; not confirmed breaches, detection coverage or security clearance.'],
 km:['PkaaJobs | ហេតុការណ៍សុវត្ថិភាពដែលបានកត់ត្រា','ពេលវេលាទិន្នន័យ (UTC)','សរុប','បើក','កំពុងស៊ើបអង្កេត','បានដោះស្រាយ','ធ្ងន់ធ្ងរសកម្ម','ខ្ពស់សកម្ម','សកម្មផ្សេងទៀត','កត់ត្រាក្នុង ២៤ ម៉ោង','ទិន្នន័យកត់ត្រាប៉ុណ្ណោះ មិនមែនការបញ្ជាក់ការរំលោភសុវត្ថិភាព ឬការធានាសុវត្ថិភាពទេ។'],
 zh:['PkaaJobs | 已记录安全事件','快照 (UTC)','记录总数','待处理','调查中','已解决','未解决严重事件','未解决高危事件','其他未解决事件','过去24小时记录','仅为事件登记记录，不代表已确认的安全泄露、检测覆盖范围或安全许可。']
};
export function formatFounderIncidentSummary(snapshot,{locale='en',now=Date.now}={}){
 const r=deriveFounderSecurityIncidentInsights(snapshot,{now}).summary,l=Object.hasOwn(labels,locale)?labels[locale]:labels.en;
 return [l[0],l[1]+': '+r.asOf,l[2]+': '+r.total,l[3]+': '+r.open+' | '+l[4]+': '+r.investigating+' | '+l[5]+': '+r.resolved,'P0 | '+l[6]+': '+r.activeCritical,'P1 | '+l[7]+': '+r.activeHigh,'P2 | '+l[8]+': '+r.otherActive,l[9]+': '+r.recordedLast24h,l[10]].join('\n');
}
