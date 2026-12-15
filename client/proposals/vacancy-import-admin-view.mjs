// Explicitly mounted, disabled-by-default import dashboard. Caller must sync
// every auth/locale change. No source activation or public job publication.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const labels={
 title:['Job aggregation control center','មជ្ឈមណ្ឌលគ្រប់គ្រងការប្រមូលការងារ','职位聚合管理中心'],
 note:['Private import records only; not published jobs or market coverage.','កំណត់ត្រានាំចូលឯកជនប៉ុណ្ណោះ មិនមែនការងារដែលបានផ្សព្វផ្សាយទេ។','仅限私有导入记录，不代表已发布职位或市场覆盖。'],
 all:['All outcomes','លទ្ធផលទាំងអស់','全部结果'],outcome:['Outcome','លទ្ធផល','结果'],from:['From date','ចាប់ពីកាលបរិច្ឆេទ','开始日期'],through:['Through date','ដល់កាលបរិច្ឆេទ','结束日期'],pending:['Awaiting review','រង់ចាំពិនិត្យ','待审核'],search:['Search','ស្វែងរក','搜索'],next:['Next page','ទំព័របន្ទាប់','下一页'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],empty:['No matching records.','មិនមានកំណត់ត្រាត្រូវគ្នា។','没有匹配记录。'],error:['Request not confirmed. Refresh before retrying.','សំណើមិនបានបញ្ជាក់។ សូមផ្ទុកឡើងវិញ។','请求未确认，请刷新后重试。'],recorded:['Review recorded. Refresh to see current records.','បានកត់ត្រាការពិនិត្យ។ សូមផ្ទុកឡើងវិញ។','审核已记录，请刷新查看。'],
 'pending-review':['New / pending review','ថ្មី / រង់ចាំពិនិត្យ','新增／待审核'],duplicate:['Exact duplicate','ស្ទួនដូចគ្នា','完全重复'],'conflict-review':['Conflict','ទំនាស់','冲突'],'possible-duplicate-review':['Possible duplicate','អាចស្ទួន','可能重复'],rejected:['Rejected by validation','បដិសេធដោយការផ្ទៀងផ្ទាត់','验证拒绝'],
 'retain-for-draft':['Retain for draft','រក្សាទុកសម្រាប់សេចក្តីព្រាង','保留为草稿'],reject:['Reject','បដិសេធ','拒绝'],'confirm-duplicate':['Confirm duplicate','បញ្ជាក់ការស្ទួន','确认重复'],confirm:['Confirm this review decision (no publication)','បញ្ជាក់ការសម្រេចពិនិត្យ (មិនផ្សព្វផ្សាយ)','确认审核决定（不发布）'],submit:['Record decision','កត់ត្រាការសម្រេច','记录决定'],cancel:['Cancel','បោះបង់','取消'],total:['Imported rows','ជួរទិន្នន័យនាំចូល','导入记录'],reference:['Batch / row','កញ្ចប់ / ជួរ','批次／行'],closing:['Closing date','ថ្ងៃផុតកំណត់','截止日期'],reviewDate:['Import date','ថ្ងៃនាំចូល','导入日期']
};
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const allowed=(o,d)=>d==='retain-for-draft'?o==='pending-review':d==='reject'?['pending-review','conflict-review','possible-duplicate-review'].includes(o):d==='confirm-duplicate'&&['duplicate','conflict-review','possible-duplicate-review'].includes(o);
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const valid=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
const idx=v=>Number.isInteger(v)&&v>=0&&v<200;
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const n=v=>Number.isSafeInteger(v)&&v>=0;
function safePage(p){
 if(p?.publicationEnabled!==false||p.statisticsScope!=='private-import-rows-date-range'||!Array.isArray(p.records)||p.records.length>25||!n(p.awaitingReview)||p.nextCursor!==null&&(!id(p.nextCursor?.batchId)||!idx(p.nextCursor?.rowIndex)))throw Error('Invalid page');
 const totals=Object.fromEntries(outcomes.map(k=>{if(!n(p.totals?.[k]))throw Error('Invalid totals');return [k,p.totals[k]];}));
 const total=Object.values(totals).reduce((a,b)=>a+b,0);if(!n(total)||p.awaitingReview>total)throw Error('Invalid total');
 const records=p.records.map(r=>{
  if(!id(r?.batchId)||!idx(r.rowIndex)||!outcomes.includes(r.outcome)||!day(r.reviewDate)||r.decision!==null&&!allowed(r.outcome,r.decision))throw Error('Invalid record');
  const fields=[r.title,r.company,r.location,r.closingDate];
  if(r.outcome==='rejected'?fields.some(v=>v!==null):!fields.slice(0,3).every(v=>typeof v==='string'&&v.length>0&&v.length<=400)||!day(r.closingDate))throw Error('Invalid fields');
  return {batchId:r.batchId,rowIndex:r.rowIndex,outcome:r.outcome,title:r.title,company:r.company,location:r.location,closingDate:r.closingDate,reviewDate:r.reviewDate,decision:r.decision,actions:r.decision===null?['retain-for-draft','reject','confirm-duplicate'].filter(d=>allowed(r.outcome,d)):[]};
 });
 return {records,totals,total,awaitingReview:p.awaitingReview,nextCursor:p.nextCursor===null?null:{batchId:p.nextCursor.batchId,rowIndex:p.nextCursor.rowIndex}};
}
export function startVacancyImportAdmin({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,makeId=()=>globalThis.crypto.randomUUID()}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function'||typeof makeId!=='function')throw Error('Dashboard container unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let dead=false,identity=null,pending=null,busy=false,page=null,selection=null,status='',filter=null;
 let outcome='',from='',through='',onlyPending=false;
 const current=()=>{const s=getSession();return !dead&&valid(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=String(text);return el;};
 const button=(k,fn,disabled=false)=>{const b=node('button',tr(k));b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b;};
 function clear(){pending?.abort();pending=null;busy=false;page=null;selection=null;status='';filter=null;outcome=from=through='';onlyPending=false;}
 function sync(){const next=current();if(next!==identity||!next){clear();identity=next;}render();return Boolean(next);}
 function render(){
  root.replaceChildren();if(!identity||current()!==identity)return;
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const controls=node('div');
  const field=(k,el)=>{const l=node('label',tr(k)+' ');l.append(el);controls.append(l);};
  const select=node('select');for(const v of ['',...outcomes]){const o=node('option',tr(v||'all'));o.value=v;select.append(o);}select.value=outcome;select.disabled=busy;select.addEventListener('change',()=>{outcome=select.value;});field('outcome',select);
  for(const [k,value,set] of [['from',from,v=>from=v],['through',through,v=>through=v]]){const input=node('input');input.type='date';input.value=value;input.disabled=busy;input.addEventListener('change',()=>set(input.value));field(k,input);}
  const check=node('input');check.type='checkbox';check.checked=onlyPending;check.disabled=busy;check.addEventListener('change',()=>{onlyPending=check.checked;});field('pending',check);
  controls.append(button('search',()=>load({outcome:outcome||null,from:from||null,through:through||null,unreviewed:onlyPending,limit:25}),busy),button('next',()=>load({...filter,cursor:page.nextCursor}),busy||!page?.nextCursor));root.append(controls);
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(page){
   const summary=node('dl');for(const [k,v] of [['total',page.total],['pending',page.awaitingReview],...outcomes.map(k=>[k,page.totals[k]])])summary.append(node('dt',tr(k)),node('dd',v));root.append(summary);
   for(const r of page.records){const card=node('section');card.append(node('h4',r.title??tr(r.outcome)),node('p',[r.company,r.location].filter(Boolean).join(' · ')),node('p',tr('reference')+': '+r.batchId+' / '+r.rowIndex),node('p',tr(r.outcome)),node('p',tr('reviewDate')+': '+r.reviewDate));if(r.closingDate)card.append(node('p',tr('closing')+': '+r.closingDate));if(r.decision)card.append(node('p',tr(r.decision)));for(const action of r.actions)card.append(button(action,()=>choose(r,action),busy));root.append(card);}
  }
  if(selection){const chosen=selection,confirm=node('input');confirm.type='checkbox';confirm.disabled=busy;const label=node('label',tr('confirm'));label.append(confirm);const submit=button('submit',()=>{if(confirm.checked&&selection===chosen&&!busy&&current()===identity)decide(chosen);},true);confirm.addEventListener('change',()=>{submit.disabled=!confirm.checked||busy;});root.append(node('p',chosen.batchId+' / '+chosen.rowIndex+' · '+tr(chosen.decision)),label,submit,button('cancel',()=>{selection=null;render();},busy));}
 }
 function choose(r,decision){if(busy||current()!==identity||!allowed(r.outcome,decision))return;selection={batchId:r.batchId,rowIndex:r.rowIndex,eventId:makeId(),expectedOutcome:r.outcome,decision,confirmation:true};render();}
 async function perform(kind,input,onSuccess){if(busy||!identity||current()!==identity)return;const before=identity,controller=new AbortController();pending=controller;busy=true;status='loading';render();const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{const result=await request(kind,input,controller.signal);if(fresh())onSuccess(result);}catch{if(fresh()){page=null;selection=null;status='error';}}finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function load(input){if(busy||current()!==identity)return;selection=null;page=null;filter={...input};return perform('list',input,p=>{page=safePage(p);status=page.records.length?'':'empty';});}
 function decide(input){return perform('decision',input,()=>{selection=null;page=null;status='recorded';});}
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
