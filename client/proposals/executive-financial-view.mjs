// Disabled-by-default founder-only executive financial review component.
// loadReport and saveFile are injected trusted dependencies; no hosted transport here.
import {projectExecutiveFinancialSummary,exportExecutiveFinancialReview} from './executive-financial-projection.mjs';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const labels={
 heading:['Executive financial review','ការពិនិត្យហិរញ្ញវត្ថុស្ថាបនិក','高管财务审核'],
 note:['Review only. Recorded payments are not recognized revenue or proof of settlement.','សម្រាប់ពិនិត្យប៉ុណ្ណោះ។ ការទូទាត់ដែលបានកត់ត្រាមិនមែនជាចំណូលដែលបានទទួលស្គាល់ ឬភស្តុតាងទូទាត់ចុងក្រោយទេ។','仅供审核，记录的付款不代表确认收入或结算证明。'],
 refresh:['Load financial review','ផ្ទុកការពិនិត្យហិរញ្ញវត្ថុ','加载财务审核'],
 export:['Export aggregate CSV','នាំចេញ CSV សរុប','导出汇总 CSV'],
 loading:['Loading review…','កំពុងផ្ទុក…','正在加载审核…'],
 error:['Review unavailable','មិនអាចផ្ទុកការពិនិត្យ','审核暂不可用'],
 exportError:['Export unavailable','មិនអាចនាំចេញ','导出暂不可用'],
 capture:['Snapshot time (UTC)','ពេលវេលាកំណត់ត្រា (UTC)','快照时间（UTC）'],
 pipeline:['Quotation pipeline','សំណើសម្រង់តម្លៃ','报价流程'],
 requestCount:['Quotation requests','សំណើសម្រង់តម្លៃ','报价申请'],
 distinctRequestingCompanies:['Requesting companies','ក្រុមហ៊ុនដែលបានស្នើ','申请公司'],
 awaitingReview:['Open quotations','សម្រង់តម្លៃមិនទាន់បិទ','未取消报价'],
 cancelled:['Cancelled quotations','សម្រង់តម្លៃបានលុបចោល','已取消报价'],
 recurring:['Recurring quotation review (not subscriptions)','ពិនិត្យសម្រង់តម្លៃប្រចាំកាល (មិនមែនការជាវ)','周期性报价审核（非订阅）'],
 unreviewed:['Unreviewed','មិនទាន់ពិនិត្យ','未审核'],
 eligible_for_review:['Eligible for further review','អាចពិនិត្យបន្ថែម','符合进一步审核条件'],
 defer:['Deferred','បានពន្យារ','暂缓'],
 reject:['Rejected','បានបដិសេធ','已拒绝'],
 payments:['Recorded payment status','ស្ថានភាពទូទាត់ដែលបានកត់ត្រា','已记录付款状态'],
 records:['Records','កំណត់ត្រា','记录'],
 pending:['Pending','កំពុងរង់ចាំ','待处理'],
 paid:['Recorded paid','បានកត់ត្រាថាបានទូទាត់','记录为已支付'],
 failed:['Failed','បរាជ័យ','失败'],
 refunded:['Refunded','បានសងប្រាក់','已退款'],
 audit:['Historical financial audit events','ប្រវត្តិព្រឹត្តិការណ៍សវនកម្មហិរញ្ញវត្ថុ','历史财务审计事件'],
 eventCount:['Review events','ព្រឹត្តិការណ៍ពិនិត្យ','审核事件'],
 distinctPaymentsWithReviewEvents:['Distinct reviewed payment records','កំណត់ត្រាទូទាត់ដែលបានពិនិត្យ','有审核事件的不同付款记录'],
 acknowledged:['Acknowledged','បានទទួលស្គាល់','已确认收到'],
 investigate:['Investigate','ស៊ើបអង្កេត','调查'],
 request_evidence:['Request evidence','ស្នើភស្តុតាង','请求证据'],
 reconciliation:['Reconciliation review','ពិនិត្យការផ្ទៀងផ្ទាត់ទូទាត់','对账审核'],
 unknown:['Statement evidence unavailable; counts unknown.','មិនមានភស្តុតាងរបាយការណ៍ទូទាត់ ចំនួនមិនទាន់ដឹង។','缺少对账单证据，数量未知。'],
 manual:['Manual review required; no settlement certification.','ត្រូវពិនិត្យដោយដៃ មិនទាន់បញ្ជាក់ការទូទាត់ចុងក្រោយ។','需要人工审核，不代表结算认证。'],
 matchedRecords:['Recorded matches','កំណត់ត្រាផ្គូផ្គង','记录匹配'],
 recordsRequiringReview:['Records requiring review','កំណត់ត្រាត្រូវពិនិត្យ','待审核记录'],
 unmatchedStatementRows:['Unmatched statement rows','ជួររបាយការណ៍មិនផ្គូផ្គង','未匹配对账单行'],
 revenue:['Recognized revenue: not established','ចំណូលដែលបានទទួលស្គាល់៖ មិនទាន់កំណត់','确认收入：尚未确定']
};
export function mountExecutiveFinancialView({enabled=false,founderId,document,root,getSession,getLocale=()=> 'en',loadReport,saveFile}={}){
 if(enabled!==true)return Object.freeze({sync(){},reset(){},destroy(){}});
 if(!uuid(founderId)||!root||[getSession,getLocale,loadReport,saveFile].some(f=>typeof f!=='function'))throw Error('Trusted founder financial view configuration required');
 let destroyed=false,identity=null,blocked=null,operation=null,report=null,exportFile=null,state='idle',version=0;
 const current=()=>{const s=getSession();return !destroyed&&s?.owner===founderId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k][getLocale()==='km'?1:String(getLocale()).startsWith('zh')?2:0];
 function clear(){operation?.abort();operation=null;report=null;exportFile=null;state='idle';}
 function sync(){const next=current();if(!next||next!==identity||next===blocked){clear();identity=next;}render();}
 function render(){
  const v=++version;root.replaceChildren();if(!identity||identity!==current()||identity===blocked)return;
  const add=(parent,tag,text)=>{const n=document.createElement(tag);n.textContent=text;parent.append(n);return n;};
  const metric=(parent,k,value)=>add(parent,'p',tr(k)+': '+String(value));
  const live=()=>v===version&&identity===current()&&identity!==blocked;
  add(root,'h3',tr('heading'));add(root,'p',tr('note'));add(root,'p',tr('revenue'));
  const refresh=add(root,'button',tr('refresh'));refresh.type='button';refresh.disabled=Boolean(operation);
  refresh.addEventListener('click',()=>{if(live()&&!operation)void load();});
  const status=add(root,'p',state==='idle'||state==='ready'?'':tr(state));status.setAttribute('role','status');
  if(!report)return;
  const exp=add(root,'button',tr('export'));exp.type='button';
  exp.addEventListener('click',()=>{if(live()&&exportFile&&!operation){try{saveFile(exportFile.filename,exportFile.content);}catch{state='exportError';render();}}});
  metric(root,'capture',report.capturedAt);
  add(root,'h4',tr('pipeline'));for(const k of ['requestCount','distinctRequestingCompanies','awaitingReview','cancelled'])metric(root,k,report.pipeline[k]);
  add(root,'h4',tr('recurring'));for(const k of ['unreviewed','eligible_for_review','defer','reject'])metric(root,k,report.pipeline.recurring.currentReview[k]);
  add(root,'h4',tr('payments'));metric(root,'records',report.recordedPayments.recordCount);
  for(const c of report.recordedPayments.currencies){add(root,'h5',c.currency);for(const k of ['pending','paid','failed','refunded'])add(root,'p',tr(k)+': '+c.statuses[k].count+' · '+c.currency+' '+c.statuses[k].recordedAmount);}
  add(root,'h4',tr('audit'));for(const k of ['eventCount','distinctPaymentsWithReviewEvents'])metric(root,k,report.audit[k]);for(const k of ['acknowledged','investigate','request_evidence'])metric(root,k,report.audit.byDecision[k]);
  add(root,'h4',tr('reconciliation'));
  if(report.reconciliation.status==='evidence-unavailable')add(root,'p',tr('unknown'));else{add(root,'p',tr('manual'));for(const k of ['matchedRecords','recordsRequiringReview','unmatchedStatementRows'])metric(root,k,report.reconciliation[k]);}
 }
 async function load(){
  const original=identity,controller=new AbortController();operation=controller;report=null;exportFile=null;state='loading';render();
  const live=()=>identity===original&&current()===original&&blocked!==original&&operation===controller&&!controller.signal.aborted;
  try{const raw=await loadReport({signal:controller.signal});if(live()){report=projectExecutiveFinancialSummary(raw);exportFile=exportExecutiveFinancialReview(raw);state='ready';}}
  catch{if(live()){report=null;exportFile=null;state='error';}}
  finally{if(operation===controller){operation=null;sync();}}
 }
 sync();return Object.freeze({sync,reset(){blocked=current();clear();render();},destroy(){destroyed=true;clear();identity=null;render();}});
}
