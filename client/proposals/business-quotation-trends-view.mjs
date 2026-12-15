// Accessible read-only historical quotation dashboard; explicitly mounted.
import {createBusinessQuotationTrendsClient,quotationTrendFilter} from './business-quotation-trends-client.mjs';
import {previousQuotationFilter,compareQuotationTrends} from './business-quotation-trends-comparison.mjs';
import {exportQuotationTrendsCsv,exportQuotationComparisonCsv} from './business-quotation-trends-export.mjs';
import {deriveQuotationStrategicInsights} from './business-quotation-trends-intelligence.mjs';
const labels={
 strategic:['Historical decision support (rule-based)','ជំនួយការសម្រេចចិត្តតាមប្រវត្តិ (ផ្អែកលើច្បាប់)','历史决策支持（规则分析）'],
 strategicNote:['Review these observations manually. Quotation activity is not market demand, sales or revenue; no automatic actions.','ពិនិត្យការសង្កេតទាំងនេះដោយដៃ។ សកម្មភាពសម្រង់តម្លៃមិនមែនតម្រូវការទីផ្សារ ការលក់ ឬចំណូលទេ។ គ្មានសកម្មភាពស្វ័យប្រវត្តិ។','请人工审核这些观察结果。报价活动不代表市场需求、销售或收入；不执行自动操作。'],
 collect_quotation_evidence:['Collect more quotation evidence before drawing conclusions.','ប្រមូលទិន្នន័យសម្រង់តម្លៃបន្ថែមមុនសន្និដ្ឋាន។','收集更多报价证据后再作判断。'],
 review_paid_service_interest:['Review interest in paid-service quotations.','ពិនិត្យចំណាប់អារម្មណ៍លើសម្រង់តម្លៃសេវាបង់ប្រាក់។','审核付费服务报价意向。'],
 investigate_current_cancellation_status:['Investigate currently cancelled quotations.','ស្វែងយល់ពីសម្រង់តម្លៃដែលបានលុបចោលបច្ចុប្បន្ន។','调查当前已取消的报价。'],
 review_requesting_company_coverage:['Review requesting-company coverage.','ពិនិត្យចំនួនក្រុមហ៊ុនដែលបានស្នើ។','审核申请公司覆盖情况。'],
 load_equal_duration_comparison:['Load the preceding equal-duration period before interpreting changes.','ផ្ទុករយៈពេលមុនដែលមានចំនួនថ្ងៃស្មើគ្នាមុនបកស្រាយការផ្លាស់ប្ដូរ។','解释变化之前，请加载上一个等长期间。'],
 quotation_activity:['Quotation activity','សកម្មភាពសម្រង់តម្លៃ','报价活动'],
 paid_service_interest:['Paid-service quotation activity','សកម្មភាពសម្រង់តម្លៃសេវាបង់ប្រាក់','付费服务报价活动'],
 requesting_company_count:['Requesting-company count','ចំនួនក្រុមហ៊ុនដែលបានស្នើ','申请公司数'],
 increase:['Increased','កើនឡើង','增加'],
 decrease:['Decreased','ថយចុះ','减少'],
 unchanged:['Unchanged','មិនផ្លាស់ប្ដូរ','不变'],
 new_activity:['New recorded activity; zero baseline','សកម្មភាពថ្មីដែលបានកត់ត្រា; មូលដ្ឋានសូន្យ','新增记录活动；基数为零'],
 paid_quotation_share_changed:['Paid-service quotation share changed','ភាគរយសម្រង់តម្លៃសេវាបង់ប្រាក់បានផ្លាស់ប្ដូរ','付费服务报价占比变化'],
 current_cancellation_share_changed:['Share of currently cancelled quotations changed','ភាគរយសម្រង់តម្លៃដែលបានលុបចោលបច្ចុប្បន្នបានផ្លាស់ប្ដូរ','当前已取消报价占比变化'],
 percentagePoints:['percentage points','ពិន្ទុភាគរយ','个百分点'],

 exportError:['Export unavailable. Reload the report or retry.','មិនអាចនាំចេញរបាយការណ៍បាន។ សូមផ្ទុកឡើងវិញ ឬព្យាយាមម្ដងទៀត។','导出暂不可用，请重新加载或重试。'],
 compare:['Compare previous equal-duration period','ប្រៀបធៀបរយៈពេលមុនដែលមានចំនួនថ្ងៃស្មើគ្នា','比较前一个等长期间'],
 comparison:['Historical quotation comparison','ប្រៀបធៀបប្រវត្តិសម្រង់តម្លៃ','历史报价对比'],
 compareNote:['Separate report snapshots; equal-duration creation cohorts, not sales or revenue growth.','របាយការណ៍ដាច់ដោយឡែក តាមរយៈពេលបង្កើតស្មើគ្នា មិនមែនកំណើនការលក់ ឬចំណូលទេ។','独立报告快照；等长创建期间，不代表销售或收入增长。'],
 compareError:['Comparison unavailable. Retry the comparison.','មិនអាចប្រៀបធៀបបាន។ សូមព្យាយាមម្ដងទៀត។','对比暂不可用，请重试。'],
 current:['Current period','រយៈពេលបច្ចុប្បន្ន','当前期间'],
 previous:['Previous period','រយៈពេលមុន','上一期间'],
 delta:['Change','ការផ្លាស់ប្ដូរ','变化'],
 percent:['Percentage change','ភាគរយផ្លាស់ប្ដូរ','百分比变化'],
 noBaseline:['Not applicable (zero baseline)','មិនអាចគណនាបាន (មូលដ្ឋានសូន្យ)','不适用（基数为零）'],

 idle:['Choose a Cambodia calendar date range.','ជ្រើសចន្លោះកាលបរិច្ឆេទតាមប្រតិទិនកម្ពុជា។','请选择柬埔寨日历日期范围。'],
 invalid:['Choose a valid date range and reporting period.','ជ្រើសចន្លោះកាលបរិច្ឆេទ និងរយៈពេលត្រឹមត្រូវ។','请选择有效日期范围和报告周期。'],
 loading:['Loading quotation trends…','កំពុងផ្ទុកនិន្នាការសម្រង់តម្លៃ…','正在加载报价趋势…'],
 error:['Quotation report unavailable. Please retry.','មិនអាចផ្ទុករបាយការណ៍សម្រង់តម្លៃបាន។ សូមព្យាយាមម្តងទៀត។','报价报告暂不可用，请重试。'],
 note:['Quotation creation periods, Cambodia time (UTC+7). Cancellation status is current, not historical cancellation events. Not sales or revenue.','រយៈពេលបង្កើតសម្រង់តម្លៃ តាមម៉ោងកម្ពុជា (UTC+7)។ ស្ថានភាពលុបចោលគឺបច្ចុប្បន្ន មិនមែនព្រឹត្តិការណ៍លុបចោលក្នុងអតីតកាល។ មិនមែនការលក់ ឬចំណូលទេ។','报价创建期间，柬埔寨时间（UTC+7）。取消状态为当前状态，并非历史取消事件。不代表销售或收入。'],
 empty:['No quotation records in this range.','មិនមានកំណត់ត្រាសម្រង់តម្លៃក្នុងចន្លោះនេះ។','此范围内没有报价记录。'],
 requests:['Quotation requests','សំណើសម្រង់តម្លៃ','报价申请'],
 paidRequests:['Paid-service quotations','សម្រង់តម្លៃសេវាបង់ប្រាក់','付费服务报价'],
 currentlyCancelled:['Currently cancelled quotations','សម្រង់តម្លៃដែលបានលុបចោលបច្ចុប្បន្ន','当前已取消报价'],
 distinctRequestingCompanies:['Distinct requesting companies','ក្រុមហ៊ុនដែលបានស្នើ','申请公司数'],
 start:['Start (inclusive)','ចាប់ផ្ដើម (រាប់បញ្ចូល)','开始（含）'],
 end:['End (exclusive)','បញ្ចប់ (មិនរាប់បញ្ចូល)','结束（不含）'],
 chart:['Quotation volume by creation period','ចំនួនសម្រង់តម្លៃតាមរយៈពេលបង្កើត','按创建期间统计报价数量']
};
export function mountBusinessQuotationTrendsView({enabled=false,origin,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,saveFile}={}){
 const names=['Controls','Start','End','Period','Load','Status','Summary','Chart','Table'];
 const n=Object.fromEntries(names.map(k=>[k,document.getElementById('adminQuotationTrends'+k)]));
 if(Object.values(n).some(v=>!v))throw Error('Historical report controls missing');
 let destroyed=false,identity=null,selection=null,report=null,state='idle',sequence=0;
 const compareButton=document.getElementById('adminQuotationTrendsCompare'),comparePanel=document.getElementById('adminQuotationTrendsComparison');
 const hasCompare=Boolean(compareButton&&comparePanel);
 const strategicPanel=document.getElementById('adminQuotationTrendsIntelligence');
 let comparison=null,compareState='idle';
 const exportButton=document.getElementById('adminQuotationTrendsExport'),comparisonExportButton=document.getElementById('adminQuotationTrendsComparisonExport');
 if((exportButton||comparisonExportButton)&&typeof saveFile!=='function')throw Error('Trusted export callback required');
 let previousReport=null,exportState='idle';


 const client=createBusinessQuotationTrendsClient({enabled,origin,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl});
 const tr=k=>labels[k][getLocale()==='km'?1:String(getLocale()).startsWith('zh')?2:0];
 const node=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=String(value);return e;};
 const raw=()=>({startDate:n.Start.value,endDate:n.End.value,period:n.Period.value});
 function filter(){try{const v=raw();quotationTrendFilter(v);return v;}catch{return null;}}
 function invalidate(){sequence++;client.cancel();report=null;state='idle';comparison=null;previousReport=null;compareState='idle';exportState='idle';}
 function render(){
  const active=client.sync(),s=active?getSession():null,next=s?s.owner+':'+s.generation:null;
  if(next!==identity||!next){identity=next;invalidate();n.Start.value='';n.End.value='';n.Period.value='month';selection=null;}
  const chosen=filter(),key=chosen?JSON.stringify(chosen):null;
  if(key!==selection){selection=key;invalidate();}
  for(const k of ['Controls','Start','End','Period'])n[k].disabled=!active;
  n.Load.disabled=!active||!chosen||state==='loading'||compareState==='loading'||exportState==='loading';
  for(const k of ['Status','Summary','Chart','Table'])n[k].replaceChildren();
  if(hasCompare){compareButton.disabled=!active||!report||state==='loading'||compareState==='loading'||exportState==='loading';comparePanel.replaceChildren();if(!compareButton.disabled){try{previousQuotationFilter(chosen);}catch{compareButton.disabled=true;}}}
  if(exportButton)exportButton.disabled=!active||!report||state==='loading'||compareState==='loading'||exportState==='loading';
  if(comparisonExportButton)comparisonExportButton.disabled=!active||!report||!comparison||!previousReport||state==='loading'||compareState==='loading'||exportState==='loading';
  strategicPanel?.replaceChildren();
  if(!active)return;
  if(!report){n.Status.append(node('p',tr(state==='idle'&&!chosen&&(n.Start.value||n.End.value)?'invalid':state)));return;}
  n.Status.append(node('p',tr('note')));
  if(exportState==='error'||exportState==='loading')n.Status.append(node('p',tr(exportState==='error'?'exportError':'loading')));
  if(!report.requestCount)n.Status.append(node('p',tr('empty')));
  const summary=node('dl'),metrics=['requests','paidRequests','currentlyCancelled','distinctRequestingCompanies'];
  for(const k of metrics){const value=k==='requests'?report.requestCount:k==='distinctRequestingCompanies'?report.distinctRequestingCompanies:report.buckets.reduce((total,b)=>total+b[k],0);summary.append(node('dt',tr(k)),node('dd',value));}
  n.Summary.append(summary);
  if(strategicPanel){
   const data=deriveQuotationStrategicInsights(report,chosen,previousReport);
   const lang=getLocale()==='km'?'km':String(getLocale()).startsWith('zh')?'zh':'en';
   const percent=new Intl.NumberFormat(lang,{style:'percent',maximumFractionDigits:2});
   const signed=new Intl.NumberFormat(lang,{style:'percent',maximumFractionDigits:2,signDisplay:'exceptZero'});
   const points=new Intl.NumberFormat(lang,{maximumFractionDigits:2,signDisplay:'exceptZero'});
   const evidenceText=e=>Object.hasOwn(e,'deltaBasisPoints')?percent.format(e.previous.basisPoints/10000)+' ('+e.previous.numerator+'/'+e.previous.denominator+') → '+percent.format(e.current.basisPoints/10000)+' ('+e.current.numerator+'/'+e.current.denominator+'); '+points.format(e.deltaBasisPoints/100)+' '+tr('percentagePoints'):Object.hasOwn(e,'changeBasisPoints')?e.previous+' → '+e.current+'; '+(e.changeBasisPoints===null?tr('noBaseline'):signed.format(e.changeBasisPoints/10000)):Object.hasOwn(e,'numerator')?e.numerator+'/'+e.denominator+' ('+percent.format(e.basisPoints/10000)+')':Object.hasOwn(e,'companies')?tr('distinctRequestingCompanies')+': '+e.companies+'; '+tr('requests')+': '+e.requests:tr('requests')+': '+e.requests;
   strategicPanel.append(node('h5',tr('strategic')),node('p',tr('strategicNote')));
   const list=node('ul');
   for(const i of data.insights){
    let label;
    if(Object.hasOwn(labels,i.code))label=tr(i.code);
    else{const prefix=['quotation_activity','paid_service_interest','requesting_company_count'].find(k=>i.code.startsWith(k+'_'));label=tr(prefix)+': '+tr(i.code.slice(prefix.length+1));}
    list.append(node('li',label+' — '+evidenceText(i.evidence)));
   }
   strategicPanel.append(list);
  }

  if(hasCompare){
   if(compareState==='loading'||compareState==='error')comparePanel.append(node('p',tr(compareState==='error'?'compareError':'loading')));
   if(comparison){
    comparePanel.append(node('h5',tr('comparison')),node('p',tr('compareNote')),node('p',tr('current')+': '+comparison.current.startDate+' – '+comparison.current.endDate),node('p',tr('previous')+': '+comparison.previous.startDate+' – '+comparison.previous.endDate));
    const table=node('table'),head=node('thead'),header=node('tr'),body=node('tbody');
    for(const k of ['comparison','current','previous','delta','percent']){const cell=node('th',tr(k));cell.setAttribute('scope','col');header.append(cell);}
    head.append(header);
    const lang=getLocale()==='km'?'km':String(getLocale()).startsWith('zh')?'zh':'en';
    const percent=new Intl.NumberFormat(lang,{style:'percent',maximumFractionDigits:2,signDisplay:'exceptZero'});
    for(const m of comparison.metrics){const row=node('tr'),label=node('th',tr(m.code));label.setAttribute('scope','row');row.append(label);for(const v of [m.current,m.previous,m.change,m.changeBasisPoints===null?tr('noBaseline'):percent.format(m.changeBasisPoints/10000)])row.append(node('td',v));body.append(row);}
    table.append(head,body);comparePanel.append(table);
   }
  }

  n.Chart.append(node('h5',tr('chart')));
  const max=Math.max(1,...report.buckets.map(b=>b.requests));
  for(const b of report.buckets){
   const section=node('div'),label=b.startDate+' – '+b.endDate+' · '+tr('requests')+': '+b.requests,meter=node('meter');
   meter.min=0;meter.max=max;meter.value=b.requests;meter.setAttribute('aria-label',label);
   section.append(node('p',label),meter);n.Chart.append(section);
  }
  const table=node('table'),head=node('thead'),header=node('tr'),body=node('tbody');
  for(const k of ['start','end',...metrics]){const cell=node('th',tr(k));cell.setAttribute('scope','col');header.append(cell);}
  head.append(header);
  for(const b of report.buckets){const row=node('tr');for(const v of [b.startDate,b.endDate,...metrics.map(k=>b[k])])row.append(node('td',v));body.append(row);}
  table.append(node('caption',tr('chart')),head,body);n.Table.append(table);
 }

 async function compare(){
  render();if(!hasCompare||compareButton.disabled||!report)return;
  const chosen=filter(),current=report,original=identity,key=selection,request=++sequence;
  comparison=null;previousReport=null;exportState='idle';compareState='loading';render();
  try{
   const prior=await client.load(previousQuotationFilter(chosen));
   if(sequence===request&&identity===original&&selection===key&&report===current&&JSON.stringify(filter())===key){comparison=compareQuotationTrends(current,prior);previousReport=prior;compareState='idle';}
  }catch{if(sequence===request&&identity===original&&selection===key)compareState='error';}
  finally{if(sequence===request&&compareState==='loading')compareState='idle';render();}
 }

 async function exportReport(kind){
  render();const button=kind==='comparison'?comparisonExportButton:exportButton;
  if(!button||button.disabled||!report)return;
  const snapshot=report,prior=previousReport,chosen=filter(),original=identity,key=selection,request=++sequence;
  exportState='loading';render();
  try{
   await ensureSession();
   const s=getSession();
   if(!client.sync()||!s||s.owner+':'+s.generation!==original||identity!==original||sequence!==request||selection!==key||JSON.stringify(filter())!==key||report!==snapshot||kind==='comparison'&&previousReport!==prior)return;
   const file=kind==='comparison'?exportQuotationComparisonCsv(snapshot,prior,chosen):exportQuotationTrendsCsv(snapshot,chosen);
   saveFile(file.filename,file.content);exportState='idle';
  }catch{if(sequence===request&&identity===original)exportState='error';}
  finally{if(sequence===request&&exportState==='loading')exportState='idle';render();}
 }
 const exportTrends=()=>exportReport('trends'),exportComparison=()=>exportReport('comparison');
 function change(){invalidate();selection=null;render();}
 async function load(){
  render();const chosen=filter();if(n.Load.disabled||!chosen)return;
  const original=identity,key=selection,request=++sequence;comparison=null;previousReport=null;exportState='idle';compareState='idle';report=null;state='loading';render();
  try{const result=await client.load(chosen);if(sequence===request&&identity===original&&selection===key&&JSON.stringify(filter())===key){report=result;state='idle';}}
  catch{if(sequence===request&&identity===original&&selection===key)state='error';}
  finally{if(sequence===request&&state==='loading')state='idle';render();}
 }
 for(const k of ['Start','End'])n[k].addEventListener('input',change);
 n.Period.addEventListener('change',change);n.Load.addEventListener('click',load);
 if(hasCompare)compareButton.addEventListener('click',compare);
 if(exportButton)exportButton.addEventListener('click',exportTrends);
 if(comparisonExportButton)comparisonExportButton.addEventListener('click',exportComparison);
 render();
 return Object.freeze({sync:render,destroy:()=>{destroyed=true;if(exportButton)exportButton.removeEventListener('click',exportTrends);if(comparisonExportButton)comparisonExportButton.removeEventListener('click',exportComparison);if(hasCompare)compareButton.removeEventListener('click',compare);for(const k of ['Start','End'])n[k].removeEventListener('input',change);n.Period.removeEventListener('change',change);n.Load.removeEventListener('click',load);render();}});
}
