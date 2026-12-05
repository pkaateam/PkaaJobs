// Read-only, explicitly mounted administrator analytics. No payment actions.
import {createSponsorshipPeriodsClient,exportSponsorshipPeriodsCsv} from './sponsorship-periods-client.mjs';
const periods=['day','month','year'],statuses=['pending','paid','failed','refunded'];
const labels={
 idle:['Select a reporting period.','ជ្រើសរើសរយៈពេលរបាយការណ៍។','选择报告周期。'],
 loading:['Loading financial records…','កំពុងផ្ទុកកំណត់ត្រាហិរញ្ញវត្ថុ…','正在加载财务记录…'],
 error:['Report unavailable. Please retry.','មិនអាចផ្ទុករបាយការណ៍បាន។ សូមព្យាយាមម្តងទៀត។','报告暂不可用，请重试。'],
 empty:['No recorded payments in the available dataset.','មិនមានកំណត់ត្រាការទូទាត់។','数据中没有付款记录。'],
 note:['Grouped by UTC record creation date, using current recorded status. Not cash flow, verified settlement or recognized revenue.','គិតតាមថ្ងៃបង្កើតកំណត់ត្រា UTC និងស្ថានភាពបច្ចុប្បន្ន។ មិនមែនលំហូរសាច់ប្រាក់ ការទូទាត់ដែលបានផ្ទៀងផ្ទាត់ ឬចំណូលទេ។','按 UTC 记录创建日期及当前记录状态汇总，不代表现金流、已验证结算或确认收入。'],
 total:['Recorded payments','កំណត់ត្រាការទូទាត់','付款记录'],
 pending:['Pending','កំពុងរង់ចាំ','待处理'],paid:['Recorded paid','បានកត់ត្រាថាបានបង់','记录为已支付'],failed:['Failed','បរាជ័យ','失败'],refunded:['Refunded','បានសងប្រាក់','已退款'],
 count:['Count','ចំនួន','数量'],amount:['Recorded amount','ចំនួនទឹកប្រាក់កត់ត្រា','记录金额']
};
export function mountSponsorshipPeriodsView({enabled=false,origin,document,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,saveFile}={}){
 const n=Object.fromEntries(['Controls','Granularity','Load','Status','Records','Previous','Next'].map(k=>[k,document.getElementById('adminBusinessPeriod'+k)]));
 if(Object.values(n).some(v=>!v))throw Error('Period reporting controls missing');
 const exportButton=document.getElementById('adminBusinessPeriodExport');
 if(exportButton&&typeof saveFile!=='function')throw Error('Trusted export callback required');
 let destroyed=false,identity=null,report=null,state='idle',page=0,sequence=0;
 const pageSize=12,client=createSponsorshipPeriodsClient({enabled,origin,getSession:()=>destroyed?null:getSession(),ensureSession,fetchImpl});
 const tr=k=>labels[k][getLocale()==='km'?1:['zh','zh-Hans','zh-CN','zh-Hant'].includes(getLocale())?2:0];
 const node=(tag,text)=>{const p=document.createElement(tag);p.textContent=text;return p;};
 function render(){
  const active=client.sync(),s=active?getSession():null,next=s?s.owner+':'+s.generation:null;
  if(next!==identity||!next){identity=next;sequence++;report=null;state='idle';page=0;n.Granularity.value='month';}
  if(report&&report.granularity!==n.Granularity.value){report=null;page=0;state='idle';}
  n.Controls.disabled=!active;n.Granularity.disabled=!active||state==='loading';n.Load.disabled=!active||state==='loading'||!periods.includes(n.Granularity.value);
  n.Previous.disabled=!active||!report||page===0;n.Next.disabled=!active||!report||(page+1)*pageSize>=report.periods.length;
  if(exportButton)exportButton.disabled=!active||!report||state==='loading';
  n.Status.replaceChildren();n.Records.replaceChildren();if(!active)return;
  if(!report){n.Status.append(node('p',tr(state)));return;}
  n.Status.append(node('p',tr('note')),node('p',tr('total')+': '+report.recordCount));
  if(!report.periods.length){n.Records.append(node('p',tr('empty')));return;}
  const ordered=report.periods.slice().reverse(),rows=ordered.slice(page*pageSize,(page+1)*pageSize);
  const maximum=Math.max(1,...rows.map(p=>p.recordCount));
  for(const p of rows){
   const section=document.createElement('section');section.append(node('h5',p.period+' · '+tr('total')+': '+p.recordCount));
   const meter=document.createElement('meter');meter.min=0;meter.max=maximum;meter.value=p.recordCount;meter.setAttribute('aria-label',p.period+' · '+tr('total')+': '+p.recordCount);section.append(meter);
   for(const c of p.currencies){
    section.append(node('h6',c.currency));const list=document.createElement('dl');
    for(const k of statuses){const metric=c.statuses[k];list.append(node('dt',tr(k)),node('dd',tr('count')+': '+metric.count+' · '+tr('amount')+': '+metric.recordedAmount+' '+c.currency));}
    section.append(list);
   }
   n.Records.append(section);
  }
 }
 async function load(){
  render();if(n.Load.disabled)return;
  const g=n.Granularity.value,original=identity,request=++sequence;report=null;state='loading';page=0;render();
  try{const result=await client.load(g);if(sequence===request&&identity===original&&n.Granularity.value===g){report=result;state='idle';}}
  catch{if(sequence===request&&identity===original)state='error';}
  finally{render();}
 }
 const change=()=>{sequence++;report=null;state='idle';page=0;render();};
 const previous=()=>{if(!n.Previous.disabled){page--;render();}};
 const next=()=>{if(!n.Next.disabled){page++;render();}};
 async function exportReport(){
  render();if(!exportButton||exportButton.disabled||!report)return;
  const snapshot=report,original=identity,request=++sequence;state='loading';report=null;render();
  try{
   await ensureSession();
   const s=getSession();if(!client.sync()||identity!==original||s.owner+':'+s.generation!==original||sequence!==request||n.Granularity.value!==snapshot.granularity)return;
   const file=exportSponsorshipPeriodsCsv(snapshot,snapshot.granularity);saveFile(file.filename,file.content);report=snapshot;state='idle';
  }catch{if(sequence===request&&identity===original)state='error';}
  finally{if(sequence===request&&state==='loading')state='idle';render();}
 }
 const bindings=[[n.Load,'click',load],[n.Granularity,'change',change],[n.Previous,'click',previous],[n.Next,'click',next]];
 if(exportButton)bindings.push([exportButton,'click',exportReport]);
 for(const [el,event,fn] of bindings)el.addEventListener(event,fn);
 render();return Object.freeze({sync:render,destroy:()=>{destroyed=true;for(const [el,event,fn] of bindings)el.removeEventListener(event,fn);render();}});
}
