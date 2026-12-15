// Inactive, read-only committed synchronization dashboard. Page metrics only.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const labels={
 title:['Committed synchronization history','ប្រវត្តិសមកាលកម្មដែលបានកត់ត្រា','已提交的同步历史'],note:['Committed private batches only. Failed, empty and unfinished attempts are not counted. These are not published vacancies.','តែកញ្ចប់ឯកជនដែលបានកត់ត្រា។ មិនរាប់ការសាកល្បងបរាជ័យ ទទេ ឬមិនទាន់ចប់។ មិនមែនការងារដែលបានផ្សព្វផ្សាយទេ។','仅统计已提交的私有批次，不包含失败、空结果或未完成尝试，并非已发布职位。'],
 source:['Source ID','លេខសម្គាល់ប្រភព','来源编号'],from:['From (UTC)','ចាប់ពី (UTC)','起始日期 (UTC)'],through:['Through (UTC)','ដល់ (UTC)','截止日期 (UTC)'],load:['Load history','ផ្ទុកប្រវត្តិ','加载历史'],next:['Next page','ទំព័របន្ទាប់','下一页'],summary:['Current page outcomes','លទ្ធផលទំព័របច្ចុប្បន្ន','当前页结果'],rows:['Imported rows','ជួរដែលបាននាំចូល','导入记录'],empty:['No committed batches on this page.','មិនមានកញ្ចប់នៅទំព័រនេះ។','本页没有已提交批次。'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],error:['History unavailable. Check source and date range (maximum 366 days).','មិនអាចផ្ទុកប្រវត្តិ។ សូមពិនិត្យប្រភព និងកាលបរិច្ឆេទ (អតិបរមា ៣៦៦ ថ្ងៃ)។','历史不可用，请检查来源和日期范围（最多 366 天）。'],
 'pending-review':['Pending review','រង់ចាំពិនិត្យ','待审核'],duplicate:['Exact duplicate','ស្ទួន','完全重复'],'conflict-review':['Conflict','ទំនាស់','冲突'],'possible-duplicate-review':['Possible duplicate','អាចស្ទួន','可能重复'],rejected:['Rejected','បដិសេធ','已拒绝']
};
export function validateHistoryPage(p,f){
 if(!source(f.sourceId)||!day(f.from)||!day(f.through)||f.from>f.through||(Date.parse(f.through)-Date.parse(f.from))/86400000>365||!Number.isInteger(f.limit)||f.limit<1||f.limit>50)throw Error('Invalid filter');
 if(p?.scope!=='committed-private-feed-batches'||p.attemptHistoryAvailable!==false||p.publicationEnabled!==false||p.retryAuthorized!==false||p.sourceId!==f.sourceId||p.from!==f.from||p.through!==f.through||!Array.isArray(p.records)||p.records.length>f.limit)throw Error('Invalid page');
 let prev=f.cursor;const pageCounts=Object.fromEntries(outcomes.map(k=>[k,0]));
 const records=p.records.map(r=>{
  if(!id(r?.batchId)||!day(r.reviewDate)||r.reviewDate<f.from||r.reviewDate>f.through||prev&&(r.reviewDate>prev.day||r.reviewDate===prev.day&&r.batchId>=prev.batchId)||!Number.isInteger(r.rowCount)||r.rowCount<1||r.rowCount>200)throw Error('Invalid batch');
  const counts=Object.fromEntries(outcomes.map(k=>{const n=r.counts?.[k];if(!Number.isInteger(n)||n<0||n>200)throw Error('Invalid outcome');pageCounts[k]+=n;return [k,n];}));
  if(Object.values(counts).reduce((a,b)=>a+b,0)!==r.rowCount)throw Error('Invalid row total');prev={day:r.reviewDate,batchId:r.batchId};return {batchId:r.batchId,reviewDate:r.reviewDate,rowCount:r.rowCount,counts};
 });
 if(outcomes.some(k=>p.pageCounts?.[k]!==pageCounts[k]))throw Error('Invalid page totals');
 if(p.nextCursor!==null&&(records.length!==f.limit||p.nextCursor?.day!==prev?.day||p.nextCursor?.batchId!==prev?.batchId))throw Error('Invalid cursor');
 return {records,pageCounts,nextCursor:p.nextCursor===null?null:{day:prev.day,batchId:prev.batchId}};
}
export function startVacancySyncHistory({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('History workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let dead=false,identity=null,pending=null,busy=false,filter={sourceId:'',from:'',through:'',cursor:null,limit:25},page=null,status='';
 const current=()=>{const s=getSession();return !dead&&id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
 const button=(k,fn,disabled=false)=>{const b=node('button',tr(k));b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b;};
 function clear(){pending?.abort();pending=null;busy=false;filter={sourceId:'',from:'',through:'',cursor:null,limit:25};page=null;status='';}
 function sync(){const next=current();if(next!==identity||!next){clear();identity=next;}render();return Boolean(next);}
 function render(){
  root.replaceChildren();if(!identity||current()!==identity)return;
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const inputs={};for(const [k,l] of [['sourceId','source'],['from','from'],['through','through']]){const input=node('input');input.type=k==='sourceId'?'text':'date';input.value=filter[k];input.disabled=busy;inputs[k]=input;const label=node('label',tr(l)+' ');label.append(input);root.append(label);}
  const capture=()=>({...filter,...Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.value])),cursor:null});
  root.append(button('load',()=>load(capture()),busy),button('next',()=>{if(page?.nextCursor)load({...filter,cursor:page.nextCursor});},busy||!page?.nextCursor));
  for(const [k,input] of Object.entries(inputs))input.addEventListener('input',()=>{if(busy||current()!==identity)return;filter={...capture(),[k]:input.value};page=null;status='';// clear stale results without stealing focus
   results.replaceChildren();nextButton.disabled=true;
  });
  // Next button is the last child appended before the results region.
  const nextButton=root.children[root.children.length-1];
  const results=node('section');const message=node('p',status?tr(status):'');message.setAttribute('role','status');results.append(message);root.append(results);
  if(!page)return;
  results.append(node('h4',tr('summary')));const dl=node('dl');for(const k of outcomes)dl.append(node('dt',tr(k)),node('dd',page.pageCounts[k]));results.append(dl);
  if(!page.records.length)results.append(node('p',tr('empty')));
  for(const r of page.records){const section=node('section');section.append(node('h4',r.reviewDate),node('p',r.batchId),node('p',tr('rows')+': '+r.rowCount));const details=node('dl');for(const k of outcomes)details.append(node('dt',tr(k)),node('dd',r.counts[k]));section.append(details);results.append(section);}
 }
 async function load(f){if(busy||!identity||current()!==identity)return;filter=f;page=null;
  if(!source(f.sourceId)||!day(f.from)||!day(f.through)||f.from>f.through||(Date.parse(f.through)-Date.parse(f.from))/86400000>365){status='error';render();return;}
  const before=identity,controller=new AbortController();pending=controller;busy=true;status='loading';render();const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{const p=await request('feedHistory',f,controller.signal);if(fresh()){page=validateHistoryPage(p,f);status='';}}catch{if(fresh())status='error';}finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
