// Read-only executive reporting. Explicit mount; no commercial activation.
import {createBusinessPerformanceClient} from './business-performance-client.mjs';
import {deriveFounderInsights,deriveFounderKpis} from './founder-intelligence.mjs';
const labels={
 kpis:['Commercial quotation indicators','សូចនាករសម្រង់តម្លៃពាណិជ្ជកម្ម','商业报价指标'],
 quotation_cancellation_share:['Quotation cancellation share','ភាគរយសម្រង់តម្លៃដែលបានលុបចោល','报价取消占比'],
 paid_quotation_share:['Paid-service quotation share','ភាគរយសម្រង់តម្លៃសេវាបង់ប្រាក់','付费服务报价占比'],
 paid_quotation_open_share:['Noncancelled paid-service quotation share','ភាគរយសម្រង់តម្លៃសេវាបង់ប្រាក់មិនទាន់លុបចោល','未取消付费服务报价占比'],
 recurring_review_coverage:['Recurring quotation review coverage','ភាគរយសម្រង់តម្លៃប្រចាំកាលដែលបានពិនិត្យ','周期性报价审核覆盖率'],
 recurring_review_backlog:['Unreviewed or deferred recurring quotation share','ភាគរយសម្រង់តម្លៃប្រចាំកាលមិនទាន់ពិនិត្យ ឬពន្យារ','未审核或暂缓周期性报价占比'],
 recurring_further_review_share:['Recurring quotations eligible for further review','ភាគរយសម្រង់តម្លៃប្រចាំកាលដែលអាចពិនិត្យបន្ថែម','符合进一步审核条件的周期性报价占比'],
 no_denominator:['Not applicable (no records)','មិនអាចគណនាបាន (គ្មានកំណត់ត្រា)','不适用（无记录）'],
 insights:['Founder decision support (rule-based)','ជំនួយការសម្រេចចិត្តស្ថាបនិក (ផ្អែកលើច្បាប់)','创始人决策支持（规则分析）'],
 no_records:['No records yet. Collect evidence before drawing conclusions.','មិនទាន់មានកំណត់ត្រា។ ប្រមូលទិន្នន័យមុនសន្និដ្ឋាន។','暂无记录，收集证据后再判断。'],
 review_backlog:['Review outstanding recurring quotations','ពិនិត្យសម្រង់តម្លៃប្រចាំកាលដែលនៅសល់','审核尚未处理的周期性报价'],
 deferred_review:['Revisit deferred reviews','ពិនិត្យការសម្រេចដែលបានពន្យារ','复查暂缓的审核'],
 further_review:['Consider further manual review','ពិចារណាពិនិត្យបន្ថែមដោយដៃ','考虑进一步人工审核'],
 cancellation_review:['Investigate quotation cancellations','ពិនិត្យការលុបចោលសម្រង់តម្លៃ','调查报价取消情况'],
 service_interest:['Most noncancelled paid-service quotations (not sales)','សម្រង់តម្លៃសេវាបង់ប្រាក់មិនទាន់លុបចោលច្រើនបំផុត (មិនមែនការលក់)','未取消付费服务报价最多（非销售）'],
 review_queue_clear:['No unreviewed or deferred open recurring quotations','មិនមានសម្រង់តម្លៃប្រចាំកាលមិនទាន់ពិនិត្យ ឬពន្យារ','无未审核或暂缓的开放周期性报价'],

 idle:['Load business performance.','ផ្ទុកលទ្ធផលអាជីវកម្ម។','加载业务表现。'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],error:['Report unavailable. Please retry.','មិនអាចផ្ទុករបាយការណ៍បាន។ សូមព្យាយាមម្តងទៀត។','报告暂不可用，请重试。'],
 note:['Recorded quotation activity and current review decisions only. Not sales, active subscriptions or recognized revenue.','សកម្មភាពសម្រង់តម្លៃ និងការសម្រេចពិនិត្យបច្ចុប្បន្នប៉ុណ្ណោះ។ មិនមែនការលក់ ការជាវសកម្ម ឬចំណូលទេ។','仅显示已记录的报价活动及当前审核决定，不代表销售、有效订阅或确认收入。'],
 requestCount:['Quotation requests','សំណើសម្រង់តម្លៃ','报价申请'],distinctRequestingCompanies:['Distinct requesting companies','ក្រុមហ៊ុនដែលបានស្នើ','申请公司数'],awaitingReview:['Open quotations','សម្រង់តម្លៃមិនទាន់បិទ','未取消报价'],cancelled:['Cancelled quotations','សម្រង់តម្លៃដែលបានលុបចោល','已取消报价'],
 services:['Service comparison','ប្រៀបធៀបសេវា','服务对比'],recurring:['Recurring quotation review','ពិនិត្យសម្រង់តម្លៃប្រចាំកាល','周期性报价审核'],
 'free-employer':['Free employer','និយោជកឥតគិតថ្លៃ','免费雇主'],'featured-single':['Single placement','ការផ្សាយម្តង','单次推广'],'featured-weekly':['Weekly featured jobs','ការងារពិសេសប្រចាំសប្តាហ៍','每周精选职位'],'sponsorship-monthly':['Monthly sponsorship','ការឧបត្ថម្ភប្រចាំខែ','每月赞助'],
 unreviewed:['Unreviewed','មិនទាន់ពិនិត្យ','未审核'],eligible_for_review:['Eligible for further review','មានសិទ្ធិពិនិត្យបន្ថែម','符合进一步审核条件'],defer:['Deferred','បានពន្យារ','暂缓'],reject:['Rejected','បានបដិសេធ','已拒绝'],
 empty:['No quotation records.','មិនមានកំណត់ត្រាសម្រង់តម្លៃ។','没有报价记录。']
};
export function mountBusinessPerformanceView({enabled=false,origin,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl}={}){
 const n=Object.fromEntries(['Controls','Load','Status','Summary','Services','Recurring'].map(k=>[k,document.getElementById('adminBusinessPerformance'+k)]));
 if(Object.values(n).some(v=>!v))throw Error('Business performance controls missing');
 let destroyed=false,identity=null,report=null,state='idle',sequence=0;
 const client=createBusinessPerformanceClient({enabled,origin,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl});
 const tr=k=>labels[k][getLocale()==='km'?1:['zh','zh-Hans','zh-CN','zh-Hant'].includes(getLocale())?2:0];
 const node=(tag,text)=>{const p=document.createElement(tag);p.textContent=text;return p;};
 const metric=(parent,k,value)=>{parent.append(node('dt',tr(k)),node('dd',String(value)));};
 function meter(parent,k,value,max){
  const label=tr(k)+': '+value,p=node('p',label),m=document.createElement('meter');m.min=0;m.max=Math.max(1,max);m.value=value;m.setAttribute('aria-label',label);parent.append(p,m);
 }
 function render(){
  const active=client.sync(),s=active?getSession():null,next=s?s.owner+':'+s.generation:null;
  if(next!==identity||!next){identity=next;sequence++;report=null;state='idle';}
  n.Controls.disabled=!active;n.Load.disabled=!active||state==='loading';
  for(const k of ['Status','Summary','Services','Recurring'])n[k].replaceChildren();
  const insightPanel=document.getElementById('adminBusinessPerformanceInsights');insightPanel?.replaceChildren();
  if(!active)return;
  if(!report){n.Status.append(node('p',tr(state)));return;}
  n.Status.append(node('p',tr('note')));
  if(!report.requestCount)n.Status.append(node('p',tr('empty')));
  const summary=document.createElement('dl');
  for(const k of ['requestCount','distinctRequestingCompanies','awaitingReview','cancelled'])metric(summary,k,report[k]);
  n.Summary.append(summary);
  n.Services.append(node('h5',tr('services')));
  const maximum=Math.max(1,...report.plans.map(p=>p.requests));
  for(const p of report.plans){
   const section=document.createElement('section'),details=document.createElement('dl');
   meter(section,p.planId,p.requests,maximum);metric(details,'awaitingReview',p.awaitingReview);metric(details,'cancelled',p.cancelled);section.append(details);n.Services.append(section);
  }
  n.Recurring.append(node('h5',tr('recurring')));
  const totals=document.createElement('dl');metric(totals,'requestCount',report.recurring.requests);metric(totals,'distinctRequestingCompanies',report.recurring.distinctRequestingCompanies);metric(totals,'cancelled',report.recurring.cancelled);n.Recurring.append(totals);
  const open=report.recurring.requests-report.recurring.cancelled;
  for(const k of ['unreviewed','eligible_for_review','defer','reject'])meter(n.Recurring,k,report.recurring.currentReview[k],open);
  if(insightPanel){
   insightPanel.append(node('h5',tr('insights')));
   const list=document.createElement('ul');
   for(const insight of deriveFounderInsights(report).insights){
    const evidence=insight.code==='no_records'?'':': '+insight.count+(insight.denominator===null?'':' / '+insight.denominator);
    const service=insight.planIds.length?' · '+insight.planIds.map(tr).join(', '):'';
    list.append(node('li',tr(insight.code)+evidence+service));
   }
   insightPanel.append(list);
   insightPanel.append(node('h5',tr('kpis')));
   const indicators=document.createElement('dl');
   const language=getLocale()==='km'?'km':String(getLocale()).startsWith('zh')?'zh':'en';
   const format=new Intl.NumberFormat(language,{style:'percent',maximumFractionDigits:2});
   for(const kpi of deriveFounderKpis(report).metrics){
    const display=kpi.basisPoints===null?tr('no_denominator'):format.format(kpi.basisPoints/10000)+' ('+kpi.numerator+' / '+kpi.denominator+')';
    metric(indicators,kpi.code,display);
   }
   insightPanel.append(indicators);
  }
 }
 async function load(){
  render();if(n.Load.disabled)return;
  const original=identity,request=++sequence;report=null;state='loading';render();
  try{const result=await client.load();if(sequence===request&&identity===original){report=result;state='idle';}}
  catch{if(sequence===request&&identity===original)state='error';}
  finally{render();}
 }
 n.Load.addEventListener('click',load);
 render();return Object.freeze({sync:render,destroy:()=>{destroyed=true;n.Load.removeEventListener('click',load);render();}});
}
