// Inactive schedule workspace; changes require independent host authorization. Configuration is not execution authority.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const labels={
 history:['Schedule configuration history','ប្រវត្តិកំណត់កាលវិភាគ','计划配置历史'],historyLoad:['Load schedule history','ផ្ទុកប្រវត្តិកាលវិភាគ','加载计划历史'],historyNext:['Next history page','ទំព័រប្រវត្តិបន្ទាប់','下一页历史'],historySource:['Source ID (optional)','លេខសម្គាល់ប្រភព (ជាជម្រើស)','来源编号（可选）'],historyNote:['Your historical configuration events only; not current permission or execution authority.','ប្រវត្តិកំណត់របស់អ្នកប៉ុណ្ណោះ។ មិនអនុញ្ញាតឱ្យដំណើរការទេ។','仅显示自己的历史配置，不代表当前权限或执行授权。'],historyEmpty:['No matching schedule events.','មិនមានព្រឹត្តិការណ៍ត្រូវគ្នា។','没有匹配的计划事件。'],prior:['Previous configuration','ការកំណត់ពីមុន','之前的配置'],updated:['Recorded configuration','ការកំណត់ដែលបានកត់ត្រា','已记录配置'],on:['Enabled','បើក','启用'],off:['Disabled','បិទ','停用'],created:['Recorded at (UTC)','កត់ត្រានៅ (UTC)','记录时间 (UTC)'],
 receipt:['Check schedule receipt','ពិនិត្យបង្កាន់ដៃកាលវិភាគ','核对计划回执'],reconciled:['Historical change confirmed. Reload current configuration. No execution authorized.','បានបញ្ជាក់ប្រវត្តិផ្លាស់ប្តូរ។ សូមផ្ទុកការកំណត់បច្ចុប្បន្ន។','历史变更已确认，请重新加载当前配置。未授权执行。'],storage:['Recovery storage unavailable. Changes blocked.','មិនអាចរក្សាទុកលេខយោង។ បានរារាំងការផ្លាស់ប្តូរ។','恢复存储不可用，已阻止变更。'],

 edit:['Edit schedule','កែប្រែកាលវិភាគ','编辑计划'],register:['Register disabled schedule','ចុះឈ្មោះកាលវិភាគបិទ','登记停用计划'],desired:['Desired enabled state','ស្ថានភាពចង់បើក','期望启用状态'],confirm:['Confirm configuration change only','បញ្ជាក់ការផ្លាស់ប្តូរការកំណត់ប៉ុណ្ណោះ','仅确认配置变更'],save:['Record schedule','កត់ត្រាកាលវិភាគ','记录计划'],cancel:['Cancel','បោះបង់','取消'],recorded:['Configuration recorded. Reload before further changes. No execution authorized.','បានកត់ត្រាការកំណត់។ សូមផ្ទុកឡើងវិញ។ មិនអនុញ្ញាតដំណើរការ។','配置已记录，继续变更前请刷新。未授权执行。'],uncertain:['Change unconfirmed. Do not retry. Further changes blocked for this workspace session.','ការផ្លាស់ប្តូរមិនទាន់បញ្ជាក់។ កុំសាកល្បងម្តងទៀត។','变更未确认，请勿重试。本工作区会话禁止继续变更。'],

 title:['Daily synchronization schedules','កាលវិភាគធ្វើសមកាលកម្មប្រចាំថ្ងៃ','每日同步计划'],
 note:['Desired configuration only. No execution authorization or independent permission verification.','បង្ហាញតែការកំណត់។ មិនអនុញ្ញាតឱ្យដំណើរការ ឬបញ្ជាក់សិទ្ធិដោយឯករាជ្យទេ។','仅显示配置，不代表执行授权或独立权限验证。'],
 load:['Load schedules','ផ្ទុកកាលវិភាគ','加载计划'],next:['Next page','ទំព័របន្ទាប់','下一页'],
 time:['Scheduled UTC time','ម៉ោងកំណត់ UTC','计划 UTC 时间'],through:['Permission through (UTC)','អនុញ្ញាតដល់ (UTC)','授权截止 (UTC)'],
 asOf:['As of (UTC)','គិតត្រឹម (UTC)','截至 (UTC)'],held:['Unresolved reservation','ការកក់មិនទាន់ដោះស្រាយ','未解决的预留'],
 yes:['Yes','បាទ/ចាស','是'],no:['No','ទេ','否'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],error:['Schedule directory unavailable.','មិនអាចផ្ទុកកាលវិភាគ។','计划目录不可用。'],empty:['No configured feed sources.','មិនមានប្រភពទិន្នន័យ។','没有已配置的数据来源。'],
 'not-configured':['Not configured','មិនទាន់កំណត់','未配置'],'schedule-disabled':['Schedule disabled','កាលវិភាគបិទ','计划已停用'],'permission-expired':['Permission expired','សិទ្ធិផុតកំណត់','授权已过期'],'source-disabled':['Source disabled','ប្រភពបិទ','来源已停用'],'unresolved-attempt':['Unresolved attempt','ការសាកល្បងមិនទាន់ដោះស្រាយ','未解决的同步尝试'],'verification-required':['Verification required','ត្រូវផ្ទៀងផ្ទាត់','需要验证']
};
const active=s=>typeof s?.owner==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
export function startVacancyScheduleDirectory({enabled=false,allowChange=false,allowReceipt=false,allowHistory=false,persistentRecovery=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,makeId=()=>globalThis.crypto.randomUUID(),getStorage=()=>globalThis.localStorage}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Schedule workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let dead=false,identity=null,revision=0,pending=null,page=null,status='',selection=null,uncertain=null,storageBlocked=false,historyPage=null,historySource='';
 const current=()=>{const s=getSession();return !dead&&active(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-CN','zh-Hans'].includes(getLocale())?2:0]??k;
 const node=(tag,value)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);return n;};
 const persist=persistentRecovery===true;
 const key=()=> 'pkaajobs:schedule-pending:v1:'+getSession().owner;
 const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
 const valid=v=>v&&typeof v==='object'&&Object.keys(v).sort().join(',')==='enabled,eventId,expectedRevision,sourceId,utcMinute'&&typeof v.sourceId==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v.sourceId)&&uuid(v.eventId)&&(v.expectedRevision===null||uuid(v.expectedRevision))&&v.eventId!==v.expectedRevision&&typeof v.enabled==='boolean'&&!(v.expectedRevision===null&&v.enabled)&&Number.isInteger(v.utcMinute)&&v.utcMinute>=0&&v.utcMinute<1440;
 const same=(a,b)=>valid(a)&&valid(b)&&Object.keys(a).every(k=>a[k]===b[k]);
 function read(){const raw=getStorage().getItem(key());if(raw===null)return null;if(typeof raw!=='string'||raw.length>512)throw Error('Invalid reference');const v=JSON.parse(raw);if(!valid(v))throw Error('Invalid reference');return v;}
 function restore(){if(!persist)return;try{const v=read();storageBlocked=false;if(v){uncertain=v;status='uncertain';}}catch{storageBlocked=true;status='storage';}}
 function reserve(ref){if(!persist)return;if(allowReceipt!==true||!valid(ref)||read()!==null)throw Error('Recovery unavailable');getStorage().setItem(key(),JSON.stringify(ref));if(!same(read(),ref))throw Error('Reference not confirmed');}
 function remove(ref){if(!persist)return;if(!same(read(),ref))throw Error('Reference changed');getStorage().removeItem(key());if(read()!==null)throw Error('Reference not cleared');}
 function clear(){pending?.abort();pending=null;page=null;status='';selection=null;uncertain=null;storageBlocked=false;historyPage=null;historySource='';}
 function render(){
  const frame=++revision;root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity,live=()=>!dead&&revision===frame&&identity===owner&&current()===owner;
  const button=(key,fn,disabled=false)=>{const b=node('button',tr(key));b.type='button';b.disabled=disabled;b.addEventListener('click',()=>{if(!b.disabled&&!dead&&revision===frame&&identity===owner&&current()===owner)fn();});return b;};
  root.append(node('h3',tr('title')),node('p',tr('note')),button('load',()=>load(null),Boolean(pending)),button('next',()=>load(page.nextCursor),Boolean(pending)||!page?.nextCursor));
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(uncertain){const ref=uncertain;root.append(node('p',ref.sourceId+' / '+ref.eventId));if(allowReceipt===true)root.append(button('receipt',()=>{if(live()&&uncertain===ref)reconcile(ref);},Boolean(pending)));}
  if(allowHistory===true){
   const section=node('section'),input=node('input'),records=node('div');input.type='text';input.maxLength=100;input.value=historySource;input.disabled=Boolean(pending);
   const label=node('label',tr('historySource')+' ');label.append(input);
   const next=button('historyNext',()=>loadHistory(historySource,historyPage.nextCursor),Boolean(pending)||!historyPage?.nextCursor);
   input.addEventListener('input',()=>{if(live()&&!pending){historySource=input.value;historyPage=null;records.replaceChildren();next.disabled=true;}});
   section.append(node('h4',tr('history')),node('p',tr('historyNote')),label,button('historyLoad',()=>loadHistory(input.value,null),Boolean(pending)),next,records);
   if(historyPage){
    if(!historyPage.records.length)records.append(node('p',tr('historyEmpty')));
    const display=(enabled,minute)=>enabled===null?'—':tr(enabled?'on':'off')+' / '+String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0')+' UTC';
    for(const r of historyPage.records){const item=node('section');item.append(node('h4',r.sourceId),node('p',r.eventId),node('p',tr('prior')+': '+display(r.priorEnabled,r.priorUtcMinute)),node('p',tr('updated')+': '+display(r.enabled,r.utcMinute)),node('p',tr('created')+': '+r.createdAt));records.append(item);}
   }
   root.append(section);
  }
  if(!page)return;
  root.append(node('p',tr('asOf')+': '+page.asOf));
  if(!page.records.length)root.append(node('p',tr('empty')));
  for(const r of page.records){
   const card=node('section'),time=r.utcMinute===null?'—':String(Math.floor(r.utcMinute/60)).padStart(2,'0')+':'+String(r.utcMinute%60).padStart(2,'0');
   card.append(node('h4',r.sourceId),node('p',tr(r.status)),node('p',tr('time')+': '+time),node('p',tr('through')+': '+r.permissionThrough),node('p',tr('held')+': '+tr(r.reservationHeld?'yes':'no')));
   if(allowChange===true)card.append(button(r.revision===null?'register':'edit',()=>{selection=r;render();},Boolean(pending)||Boolean(uncertain)||storageBlocked));
   root.append(card);
  }
  if(selection&&allowChange===true&&!uncertain&&!storageBlocked){
   const selected=selection,form=node('section');form.append(node('h4',selected.sourceId));
   const time=node('input');time.type='time';time.value=selected.utcMinute===null?'00:00':String(Math.floor(selected.utcMinute/60)).padStart(2,'0')+':'+String(selected.utcMinute%60).padStart(2,'0');
   const enabled=node('input');enabled.type='checkbox';enabled.checked=selected.enabled===true;enabled.disabled=selected.revision===null;
   const confirm=node('input');confirm.type='checkbox';
   for(const [key,input] of [['time',time],['desired',enabled],['confirm',confirm]]){const label=node('label',tr(key)+' ');label.append(input);form.append(label);}
   const save=button('save',()=>{
    if(!live()||!confirm.checked||selection!==selected||pending||uncertain||!page?.records.includes(selected)||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time.value))return;
    const minute=Number(time.value.slice(0,2))*60+Number(time.value.slice(3)),desired=enabled.checked===true;
    if(selected.revision===null&&desired||selected.enabled===desired&&selected.utcMinute===minute)return;
    if(desired&&(!selected.importAllowed||!selected.retrievalConfigured||selected.permissionThrough<page.asOf))return;
    const eventId=makeId();if(typeof eventId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(eventId)||eventId===selected.revision)return;
    change({sourceId:selected.sourceId,eventId,expectedRevision:selected.revision,enabled:desired,utcMinute:minute,confirmation:true});
   },true);
   confirm.addEventListener('change',()=>{if(live())save.disabled=!confirm.checked;});
   for(const input of [time,enabled]){const reset=()=>{if(live()){confirm.checked=false;save.disabled=true;}};input.addEventListener('input',reset);input.addEventListener('change',reset);}
   form.append(save,button('cancel',()=>{selection=null;render();}));root.append(form);
  }
 }
 async function change(input){
  if(allowChange!==true||pending||uncertain||storageBlocked||!identity||current()!==identity)return;
  const {confirmation,...ref}=input;
  try{reserve(ref);}catch{restore();if(!uncertain){storageBlocked=true;status='storage';}selection=null;render();return;}
  uncertain=ref;
  const owner=identity,c=new AbortController();pending=c;page=null;selection=null;status='loading';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{await request('scheduleChange',input,c.signal);if(fresh()){remove(ref);uncertain=null;status='recorded';}}
  catch{if(fresh()){uncertain=ref;status='uncertain';}}
  finally{if(fresh()){pending=null;render();}}
 }
 async function loadHistory(value,cursor){
  if(allowHistory!==true||pending||!identity||current()!==identity||typeof value!=='string'||value!==''&&!/^[a-z0-9][a-z0-9-]{0,99}$/.test(value))return;
  historySource=value;historyPage=null;selection=null;
  const owner=identity,c=new AbortController();pending=c;status='loading';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{const p=await request('scheduleHistory',{sourceId:value||null,cursor,limit:25},c.signal);if(fresh()){historyPage=p;status=storageBlocked?'storage':uncertain?'uncertain':'';}}
  catch{if(fresh()){historyPage=null;status=storageBlocked?'storage':uncertain?'uncertain':'error';}}
  finally{if(fresh()){pending=null;render();}}
 }
 async function reconcile(ref){
  if(allowReceipt!==true||pending||uncertain!==ref||!identity||current()!==identity)return;
  const owner=identity,c=new AbortController();pending=c;page=null;selection=null;status='loading';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{const r=await request('scheduleReceipt',ref,c.signal);if(fresh()){if(r.status==='recorded'){remove(ref);uncertain=null;storageBlocked=false;status='reconciled';}else status='uncertain';}}
  catch{if(fresh())status='uncertain';}
  finally{if(fresh()){pending=null;render();}}
 }
 async function load(cursor){
  if(pending||!identity||current()!==identity)return;
  const owner=identity,c=new AbortController();pending=c;page=null;selection=null;status='loading';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{const p=await request('scheduleDirectory',{cursor,limit:25},c.signal);if(fresh()){page=p;status=storageBlocked?'storage':uncertain?'uncertain':'';}}
  catch{if(fresh()){page=null;status='error';}}
  finally{if(fresh()){pending=null;render();}}
 }
 function sync(){const next=current();if(!next||identity!==next){clear();identity=next;if(next)restore();}render();return Boolean(next);}
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
