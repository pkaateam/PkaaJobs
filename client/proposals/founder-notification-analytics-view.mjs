// Read-only notification reservation cohorts; current outcomes, not delivery events.
import {createFounderNotificationAnalyticsClient,notificationAnalyticsFilter,exportFounderNotificationAnalyticsCsv} from './founder-notification-analytics-client.mjs';
const outcomes=['claimed','delivered','not_sent','uncertain'],categories=['ci_result','security_alert','infrastructure_alert','daily_report'];
const labels={
 idle:['Choose a UTC reporting range.','ជ្រើសចន្លោះរបាយការណ៍ UTC។','请选择 UTC 报告日期范围。'],
 invalid:['Choose a valid range and period.','ជ្រើសចន្លោះ និងរយៈពេលត្រឹមត្រូវ។','请选择有效日期范围和周期。'],
 loading:['Loading report…','កំពុងផ្ទុករបាយការណ៍…','正在加载报告…'],
 error:['Report unavailable. Reload to retry.','មិនអាចផ្ទុករបាយការណ៍បាន។ សូមផ្ទុកឡើងវិញ។','报告不可用，请重新加载。'],
 changed:['Report changed. Review the refreshed report before exporting.','របាយការណ៍បានផ្លាស់ប្ដូរ។ សូមពិនិត្យឡើងវិញមុននាំចេញ។','报告已变化，请审核更新后的报告再导出。'],
 note:['UTC reservation cohorts with current recorded outcomes. Not transmission events, read confirmations or security incident counts.','ក្រុមកំណត់ត្រាតាមថ្ងៃរក្សាទុក UTC និងលទ្ធផលបច្ចុប្បន្ន។ មិនមែនព្រឹត្តិការណ៍ផ្ញើ ការបញ្ជាក់ការអាន ឬចំនួនឧបទ្ទវហេតុសុវត្ថិភាពទេ។','按 UTC 预留日期分组，显示当前记录结果。不代表发送事件、已读确认或安全事件数量。'],
 empty:['No retained receipts in the selected range.','មិនមានកំណត់ត្រាដែលបានរក្សាទុកក្នុងចន្លោះនេះ។','所选范围内无保留回执。'],
 receiptCount:['Recorded receipts','កំណត់ត្រាបង្កាន់ដៃ','记录回执'],
 manualReviewRequired:['Manual review required','ត្រូវពិនិត្យដោយដៃ','需要人工审核'],
 claimed:['Claimed','បានរក្សាទុក','已预留'],delivered:['Recorded delivered','បានកត់ត្រាថាបញ្ជូន','记录为已送达'],not_sent:['Not sent','មិនបានផ្ញើ','未发送'],uncertain:['Uncertain','មិនប្រាកដ','不确定'],
 ci_result:['Development verification','ការផ្ទៀងផ្ទាត់ការអភិវឌ្ឍ','开发验证'],security_alert:['Security alert receipts','កំណត់ត្រាជូនដំណឹងសុវត្ថិភាព','安全提醒回执'],infrastructure_alert:['Infrastructure alert','ការជូនដំណឹងហេដ្ឋារចនាសម្ព័ន្ធ','基础设施提醒'],daily_report:['Executive report','របាយការណ៍ស្ថាបនិក','创始人报告'],
 start:['Start (inclusive)','ចាប់ផ្ដើម (រាប់បញ្ចូល)','开始（含）'],end:['End (exclusive)','បញ្ចប់ (មិនរាប់បញ្ចូល)','结束（不含）'],
 chart:['Receipts by reservation period','កំណត់ត្រាតាមរយៈពេលរក្សាទុក','按预留期间统计回执'],category:['Receipt category comparison','ប្រៀបធៀបប្រភេទកំណត់ត្រា','回执类别比较']
};
export function mountFounderNotificationAnalyticsView({enabled=false,origin,founderId,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,saveFile}={}){
 const keys=['Controls','Start','End','Period','Load','Export','Status','Summary','Chart','Categories','Table'];
 const n=Object.fromEntries(keys.map(k=>[k,document.getElementById('founderNoticeAnalytics'+k)]));
 if(Object.values(n).some(v=>!v)||typeof saveFile!=='function')throw Error('Trusted notification analytics controls required');
 let destroyed=false,identity=null,selection=null,report=null,state='idle',sequence=0;
 const client=createFounderNotificationAnalyticsClient({enabled,origin,founderId,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl});
 const tr=k=>labels[k][getLocale()==='km'?1:String(getLocale()).startsWith('zh')?2:0];
 const node=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=String(value);return e;};
 const raw=()=>({startDate:n.Start.value,endDate:n.End.value,period:n.Period.value});
 function filter(){try{const f=raw();notificationAnalyticsFilter(f);return f;}catch{return null;}}
 function invalidate(){sequence++;client.cancel();report=null;state='idle';}
 function meter(parent,label,value,max){const m=node('meter');m.min=0;m.max=max;m.value=value;m.setAttribute('aria-label',label);const item=node('div');item.append(node('p',label),m);parent.append(item);}
 function render(){
  const active=client.sync(),s=active?getSession():null,next=s?s.owner+':'+s.generation:null;
  if(next!==identity||!next){identity=next;invalidate();n.Start.value='';n.End.value='';n.Period.value='month';selection=null;}
  const chosen=filter(),key=chosen?JSON.stringify(chosen):null;
  if(key!==selection){selection=key;invalidate();}
  const busy=state==='loading';
  n.Status.setAttribute('role','status');n.Status.setAttribute('aria-live','polite');
  n.Summary.setAttribute('aria-busy',String(busy));
  for(const k of ['Controls','Start','End','Period'])n[k].disabled=!active||busy;
  n.Load.disabled=!active||busy||!chosen;n.Export.disabled=!active||busy||!report;
  for(const k of ['Status','Summary','Chart','Categories','Table'])n[k].replaceChildren();
  if(!active)return;
  if(!report){n.Status.append(node('p',tr(state==='idle'&&!chosen&&(n.Start.value||n.End.value)?'invalid':state)));return;}
  n.Status.append(node('p',tr('note')));if(state==='changed')n.Status.append(node('p',tr('changed')));
  if(!report.totals.receiptCount)n.Status.append(node('p',tr('empty')));
  const summary=node('dl');for(const k of ['receiptCount',...outcomes,'manualReviewRequired'])summary.append(node('dt',tr(k)),node('dd',report.totals.outcomes[k]??report.totals[k]));n.Summary.append(summary);
  n.Chart.append(node('h5',tr('chart')));
  const max=Math.max(1,...report.buckets.map(b=>b.receiptCount));
  for(const b of report.buckets)meter(n.Chart,b.startDate+' – '+b.endDate+' · '+tr('receiptCount')+': '+b.receiptCount,b.receiptCount,max);
  n.Categories.append(node('h5',tr('category')));const catMax=Math.max(1,...categories.map(k=>report.totals.categories[k]));
  for(const k of categories)meter(n.Categories,tr(k)+': '+report.totals.categories[k],report.totals.categories[k],catMax);
  // Each period is a compact semantic table, avoiding a wide mobile-only grid.
  for(const b of report.buckets){
   const table=node('table'),body=node('tbody');table.append(node('caption',b.startDate+' – '+b.endDate+' UTC'));
   for(const k of ['receiptCount',...outcomes,...categories,'manualReviewRequired']){const row=node('tr'),heading=node('th',tr(k));heading.setAttribute('scope','row');row.append(heading,node('td',b.outcomes[k]??b.categories[k]??b[k]));body.append(row);}
   table.append(body);n.Table.append(table);
  }
 }
 async function load(exporting=false){
  render();if((exporting?n.Export:n.Load).disabled)return;
  const chosen=filter(),original=identity,key=selection,request=++sequence,snapshot=report;report=null;state='loading';render();
  try{
   const fresh=await client.load(chosen),s=getSession();
   if(!client.sync()||!s||s.owner+':'+s.generation!==original||identity!==original||sequence!==request||selection!==key||JSON.stringify(filter())!==key)return;
   if(exporting&&JSON.stringify(fresh)!==JSON.stringify(snapshot)){report=fresh;state='changed';return;}
   if(exporting){const file=exportFounderNotificationAnalyticsCsv(fresh,chosen);saveFile(file.filename,file.content);}
   report=fresh;state='idle';
  }catch{if(sequence===request&&identity===original)state='error';}
  finally{if(sequence===request&&state==='loading')state='idle';render();}
 }
 const change=()=>{invalidate();selection=null;render();};
 const handlers=[['Start','input',change],['End','input',change],['Start','change',change],['End','change',change],['Period','change',change],['Load','click',()=>load()],['Export','click',()=>load(true)]];
 for(const [k,event,fn] of handlers)n[k].addEventListener(event,fn);
 render();return Object.freeze({sync:render,destroy:()=>{destroyed=true;for(const [k,event,fn] of handlers)n[k].removeEventListener(event,fn);render();}});
}
