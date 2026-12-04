// Disabled-by-default administrator monitoring; no execution or recovery action.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const states=['reserved','uncertain','recorded','empty'],filters=['all','unresolved',...states];
const labels={
 title:['Scheduled synchronization executions','ការដំណើរការសមកាលកម្មតាមកាលវិភាគ','计划同步执行记录'],
 note:['Read-only history. Counts cover this page only. A consumed daily slot cannot authorize another execution.','ប្រវត្តិសម្រាប់មើលប៉ុណ្ណោះ។ ចំនួនគិតត្រឹមទំព័រនេះ។ ការកក់ប្រចាំថ្ងៃមិនអនុញ្ញាតឱ្យដំណើរការម្តងទៀតទេ។','只读历史。计数仅限当前页。已占用的每日时段不授权再次执行。'],
 source:['Source ID (optional)','លេខសម្គាល់ប្រភព (ជាជម្រើស)','来源编号（可选）'],from:['From (UTC)','ចាប់ពី (UTC)','起始日期 (UTC)'],through:['Through (UTC)','រហូតដល់ (UTC)','截止日期 (UTC)'],state:['Status','ស្ថានភាព','状态'],
 all:['All statuses','គ្រប់ស្ថានភាព','全部状态'],unresolved:['Unresolved','មិនទាន់ដោះស្រាយ','未解决'],reserved:['Reserved','បានកក់','已预留'],uncertain:['Uncertain','មិនទាន់បញ្ជាក់','不确定'],recorded:['Recorded','បានកត់ត្រា','已记录'],empty:['Empty feed','ទិន្នន័យទទេ','空数据源'],
 load:['Load executions','ផ្ទុកការដំណើរការ','加载执行记录'],next:['Next page','ទំព័របន្ទាប់','下一页'],summary:['Current page counts','ចំនួនទំព័របច្ចុប្បន្ន','当前页计数'],
 started:['Started (UTC)','ចាប់ផ្តើម (UTC)','开始 (UTC)'],finished:['Finished (UTC)','បញ្ចប់ (UTC)','完成 (UTC)'],slot:['Daily slot consumed','បានប្រើការកក់ប្រចាំថ្ងៃ','每日时段已占用'],held:['Reservation still held','ការកក់នៅតែជាប់សោ','预留仍锁定'],revision:['Schedule revision','កំណែកាលវិភាគ','计划版本'],
 none:['No matching executions.','គ្មានការដំណើរការដែលត្រូវគ្នា។','没有匹配的执行记录。'],loading:['Loading…','កំពុងផ្ទុក…','加载中…'],invalid:['Enter a valid UTC date range of at most 366 days.','បញ្ចូលចន្លោះកាលបរិច្ឆេទ UTC មិនលើសពី 366 ថ្ងៃ។','请输入不超过 366 天的有效 UTC 日期范围。'],error:['History unavailable.','មិនអាចផ្ទុកប្រវត្តិ។','历史记录不可用。']
};
export function startVacancyScheduledExecutions({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Execution workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 const defaults=()=>({sourceId:null,from:'',through:'',state:'all',cursor:null,limit:25});
 let dead=false,identity=null,revision=0,pending=null,filter=defaults(),page=null,status='';
 const current=()=>{const s=getSession();return !dead&&id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-CN','zh-Hans','zh-TW','zh-Hant'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
 function clear(){pending?.abort();pending=null;filter=defaults();page=null;status='';}
 function render(){
  const frame=++revision;root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity,live=()=>!dead&&frame===revision&&identity===owner&&current()===owner;
  const button=(k,fn,disabled=false)=>{const b=node('button',tr(k));b.type='button';b.disabled=disabled;b.addEventListener('click',()=>{if(live()&&!b.disabled)fn();});return b;};
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const controls={};
  for(const [key,type,value] of [['source','text',filter.sourceId??''],['from','date',filter.from],['through','date',filter.through]]){
   const input=node('input');input.type=type;input.value=value;input.disabled=Boolean(pending);if(type==='text')input.maxLength=100;controls[key]=input;
   const label=node('label',tr(key)+' ');label.append(input);root.append(label);
  }
  const select=node('select');for(const k of filters){const option=node('option',tr(k));option.value=k;select.append(option);}select.value=filter.state;select.disabled=Boolean(pending);
  const stateLabel=node('label',tr('state')+' ');stateLabel.append(select);
  const capture=()=>({sourceId:controls.source.value||null,from:controls.from.value,through:controls.through.value,state:select.value,cursor:null,limit:25});
  const next=button('next',()=>{if(page?.nextCursor)load({...filter,cursor:page.nextCursor});},Boolean(pending)||!page?.nextCursor);
  root.append(stateLabel,button('load',()=>load(capture()),Boolean(pending)),next);
  const results=node('section');root.append(results);
  const edited=()=>{if(!live()||pending)return;filter=capture();page=null;status='';results.replaceChildren();next.disabled=true;};
  for(const input of Object.values(controls))input.addEventListener('input',edited);select.addEventListener('change',edited);
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');results.append(message);
  if(!page)return;
  results.append(node('h4',tr('summary')));const counts=node('dl');for(const k of states)counts.append(node('dt',tr(k)),node('dd',page.pageCounts[k]));results.append(counts);
  if(!page.records.length)results.append(node('p',tr('none')));
  for(const r of page.records){const card=node('section');card.append(node('h4',r.sourceId+' / '+r.slotDate),node('p',r.batchId),node('p',tr('revision')+': '+r.scheduleRevision),node('p',tr(r.state)),node('p',tr('started')+': '+r.startedAt),node('p',tr('slot')));if(r.reservationHeld)card.append(node('p',tr('held')));else card.append(node('p',tr('finished')+': '+r.finishedAt));results.append(card);}
 }
 async function load(f){
  if(pending||!identity||current()!==identity)return;
  filter=f;page=null;
  if(f.sourceId!==null&&!/^[a-z0-9][a-z0-9-]{0,99}$/.test(f.sourceId)||!day(f.from)||!day(f.through)||f.from>f.through||(Date.parse(f.through)-Date.parse(f.from))/86400000>365||!filters.includes(f.state)){status='invalid';render();return;}
  const owner=identity,c=new AbortController();pending=c;status='loading';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{const p=await request('scheduledExecutions',f,c.signal);if(fresh()){page=p;status='';}}
  catch{if(fresh()){page=null;status='error';}}
  finally{if(fresh()){pending=null;render();}}
 }
 function sync(){const next=current();if(!next||identity!==next){clear();identity=next;}render();return Boolean(next);}
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
