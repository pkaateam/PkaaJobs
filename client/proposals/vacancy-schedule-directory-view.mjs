// Inactive read-only schedule workspace. Configuration is not execution authority.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const labels={
 title:['Daily synchronization schedules','កាលវិភាគធ្វើសមកាលកម្មប្រចាំថ្ងៃ','每日同步计划'],
 note:['Desired configuration only. No execution authorization or independent permission verification.','បង្ហាញតែការកំណត់។ មិនអនុញ្ញាតឱ្យដំណើរការ ឬបញ្ជាក់សិទ្ធិដោយឯករាជ្យទេ។','仅显示配置，不代表执行授权或独立权限验证。'],
 load:['Load schedules','ផ្ទុកកាលវិភាគ','加载计划'],next:['Next page','ទំព័របន្ទាប់','下一页'],
 time:['Scheduled UTC time','ម៉ោងកំណត់ UTC','计划 UTC 时间'],through:['Permission through (UTC)','អនុញ្ញាតដល់ (UTC)','授权截止 (UTC)'],
 asOf:['As of (UTC)','គិតត្រឹម (UTC)','截至 (UTC)'],held:['Unresolved reservation','ការកក់មិនទាន់ដោះស្រាយ','未解决的预留'],
 yes:['Yes','បាទ/ចាស','是'],no:['No','ទេ','否'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],error:['Schedule directory unavailable.','មិនអាចផ្ទុកកាលវិភាគ។','计划目录不可用。'],empty:['No configured feed sources.','មិនមានប្រភពទិន្នន័យ។','没有已配置的数据来源。'],
 'not-configured':['Not configured','មិនទាន់កំណត់','未配置'],'schedule-disabled':['Schedule disabled','កាលវិភាគបិទ','计划已停用'],'permission-expired':['Permission expired','សិទ្ធិផុតកំណត់','授权已过期'],'source-disabled':['Source disabled','ប្រភពបិទ','来源已停用'],'unresolved-attempt':['Unresolved attempt','ការសាកល្បងមិនទាន់ដោះស្រាយ','未解决的同步尝试'],'verification-required':['Verification required','ត្រូវផ្ទៀងផ្ទាត់','需要验证']
};
const active=s=>typeof s?.owner==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
export function startVacancyScheduleDirectory({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Schedule workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let dead=false,identity=null,revision=0,pending=null,page=null,status='';
 const current=()=>{const s=getSession();return !dead&&active(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-CN','zh-Hans'].includes(getLocale())?2:0]??k;
 const node=(tag,value)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=String(value);return n;};
 function clear(){pending?.abort();pending=null;page=null;status='';}
 function render(){
  const frame=++revision;root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity;
  const button=(key,fn,disabled=false)=>{const b=node('button',tr(key));b.type='button';b.disabled=disabled;b.addEventListener('click',()=>{if(!b.disabled&&!dead&&revision===frame&&identity===owner&&current()===owner)fn();});return b;};
  root.append(node('h3',tr('title')),node('p',tr('note')),button('load',()=>load(null),Boolean(pending)),button('next',()=>load(page.nextCursor),Boolean(pending)||!page?.nextCursor));
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(!page)return;
  root.append(node('p',tr('asOf')+': '+page.asOf));
  if(!page.records.length)root.append(node('p',tr('empty')));
  for(const r of page.records){
   const card=node('section'),time=r.utcMinute===null?'—':String(Math.floor(r.utcMinute/60)).padStart(2,'0')+':'+String(r.utcMinute%60).padStart(2,'0');
   card.append(node('h4',r.sourceId),node('p',tr(r.status)),node('p',tr('time')+': '+time),node('p',tr('through')+': '+r.permissionThrough),node('p',tr('held')+': '+tr(r.reservationHeld?'yes':'no')));
   root.append(card);
  }
 }
 async function load(cursor){
  if(pending||!identity||current()!==identity)return;
  const owner=identity,c=new AbortController();pending=c;page=null;status='loading';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{const p=await request('scheduleDirectory',{cursor,limit:25},c.signal);if(fresh()){page=p;status='';}}
  catch{if(fresh()){page=null;status='error';}}
  finally{if(fresh()){pending=null;render();}}
 }
 function sync(){const next=current();if(!next||identity!==next){clear();identity=next;}render();return Boolean(next);}
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
