// Inactive read-only administrator operational monitoring.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const states=['running','unconfirmed','completed','stopped'],filters=['all','unresolved',...states];
const labels={
 title:['Scheduler operational monitoring','ការតាមដានប្រតិបត្តិការកាលវិភាគ','调度运行监控'],
 note:['Read-only historical snapshot. No execution, recovery or retry authorization.','ទិន្នន័យប្រវត្តិសម្រាប់មើលប៉ុណ្ណោះ។ មិនអនុញ្ញាតឱ្យដំណើរការ ស្ដារ ឬសាកល្បងម្តងទៀតទេ។','只读历史快照，不授权执行、恢复或重试。'],
 unknown:['Global admission status not confirmed','មិនទាន់បញ្ជាក់ស្ថានភាពអនុញ្ញាតសរុប','全局准入状态未确认'],
 held:['Global admission blocked by unresolved invocation','ការអនុញ្ញាតសរុបត្រូវបានរារាំងដោយការដំណើរការមិនទាន់ដោះស្រាយ','未解决的调用阻止全局准入'],
 clear:['No unresolved invocation observed; execution not authorized','មិនឃើញការដំណើរការមិនទាន់ដោះស្រាយ។ មិនមែនជាការអនុញ្ញាតឱ្យដំណើរការទេ។','未观察到未解决调用；不代表授权执行'],
 blocker:['Global blocker (independent of filters)','ការរារាំងសរុប (មិនអាស្រ័យលើតម្រង)','全局阻塞项（独立于筛选条件）'],
 from:['From (UTC)','ចាប់ពី (UTC)','起始日期 (UTC)'],through:['Through (UTC)','រហូតដល់ (UTC)','截止日期 (UTC)'],state:['Status','ស្ថានភាព','状态'],
 all:['All statuses','គ្រប់ស្ថានភាព','全部状态'],unresolved:['Unresolved','មិនទាន់ដោះស្រាយ','未解决'],running:['Running / interrupted','កំពុងដំណើរការ / ត្រូវបានរំខាន','运行中 / 已中断'],unconfirmed:['Unconfirmed','មិនទាន់បញ្ជាក់','未确认'],completed:['Completed','បានបញ្ចប់','已完成'],stopped:['Stopped','បានបញ្ឈប់','已停止'],
 load:['Load invocations','ផ្ទុកការដំណើរការ','加载调用记录'],next:['Next page','ទំព័របន្ទាប់','下一页'],summary:['Current page counts','ចំនួនទំព័របច្ចុប្បន្ន','当前页计数'],
 started:['Started (UTC)','ចាប់ផ្តើម (UTC)','开始 (UTC)'],finished:['Finished (UTC)','បញ្ចប់ (UTC)','完成 (UTC)'],capacity:['Source limit','ចំនួនប្រភពអតិបរមា','来源上限'],recorded:['Recorded sources','ប្រភពបានកត់ត្រា','已记录来源'],empty:['Empty sources','ប្រភពទទេ','空来源'],unknownCounts:['Outcome counts unknown','មិនដឹងចំនួនលទ្ធផល','结果计数未知'],
 none:['No matching invocations.','គ្មានការដំណើរការដែលត្រូវគ្នា។','没有匹配的调用记录。'],loading:['Loading…','កំពុងផ្ទុក…','加载中…'],invalid:['Enter a valid UTC date range of at most 366 days.','បញ្ចូលចន្លោះកាលបរិច្ឆេទ UTC មិនលើសពី 366 ថ្ងៃ។','请输入不超过 366 天的有效 UTC 日期范围。'],error:['Scheduler history unavailable.','មិនអាចផ្ទុកប្រវត្តិកាលវិភាគ។','调度历史不可用。']
};
export function startVacancySchedulerHistory({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Scheduler workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 const defaults=()=>({from:'',through:'',state:'all',cursor:null,limit:25});
 let dead=false,identity=null,revision=0,pending=null,filter=defaults(),page=null,status='';
 const current=()=>{const s=getSession();return !dead&&id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-CN','zh-Hans','zh-TW','zh-Hant'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
 function clear(){pending?.abort();pending=null;filter=defaults();page=null;status='';}
 function card(r){const c=node('section');c.append(node('h4',r.invocationId),node('p',tr(r.state)),node('p',tr('started')+': '+r.startedAt),node('p',tr('capacity')+': '+r.maxSources));if(r.finishedAt)c.append(node('p',tr('finished')+': '+r.finishedAt));if(r.counts===null)c.append(node('p',tr('unknownCounts')));else{const dl=node('dl');for(const k of ['recorded','empty','unconfirmed'])dl.append(node('dt',tr(k)),node('dd',r.counts[k]));c.append(dl);}return c;}
 function render(){
  const frame=++revision;root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity,live=()=>!dead&&frame===revision&&identity===owner&&current()===owner;
  const button=(k,fn,disabled=false)=>{const b=node('button',tr(k));b.type='button';b.disabled=disabled;b.addEventListener('click',()=>{if(live()&&!b.disabled)fn();});return b;};
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const controls={};
  for(const key of ['from','through']){const n=node('input');n.type='date';n.value=filter[key];n.disabled=Boolean(pending);controls[key]=n;const label=node('label',tr(key)+' ');label.append(n);root.append(label);}
  const select=node('select');for(const k of filters){const option=node('option',tr(k));option.value=k;select.append(option);}select.value=filter.state;select.disabled=Boolean(pending);
  const label=node('label',tr('state')+' ');label.append(select);
  const capture=()=>({from:controls.from.value,through:controls.through.value,state:select.value,cursor:null,limit:25});
  const next=button('next',()=>{if(page?.nextCursor)load({...filter,cursor:page.nextCursor});},Boolean(pending)||!page?.nextCursor);
  root.append(label,button('load',()=>load(capture()),Boolean(pending)),next);
  const results=node('section');root.append(results);
  const indicator=node('p',tr(page?page.globalAdmissionHeld?'held':'clear':'unknown'));indicator.setAttribute('role','status');results.append(indicator);
  const edited=()=>{if(!live()||pending)return;filter=capture();page=null;status='';indicator.textContent=tr('unknown');results.replaceChildren(indicator);next.disabled=true;};
  for(const input of Object.values(controls))input.addEventListener('input',edited);select.addEventListener('change',edited);
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');results.append(message);
  if(!page)return;
  if(page.blocker)results.append(node('h4',tr('blocker')),card(page.blocker));
  const counts=node('dl');for(const k of states)counts.append(node('dt',tr(k)),node('dd',page.pageCounts[k]));results.append(node('h4',tr('summary')),counts);
  if(!page.records.length)results.append(node('p',tr('none')));
  for(const r of page.records)results.append(card(r));
 }
 async function load(f){
  if(pending||!identity||current()!==identity)return;filter=f;page=null;
  if(!day(f.from)||!day(f.through)||f.from>f.through||(Date.parse(f.through)-Date.parse(f.from))/86400000>365||!filters.includes(f.state)){status='invalid';render();return;}
  const owner=identity,c=new AbortController();pending=c;status='loading';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{const p=await request('schedulerHistory',f,c.signal);if(fresh()){page=p;status='';}}
  catch{if(fresh()){page=null;status='error';}}
  finally{if(fresh()){pending=null;render();}}
 }
 function sync(){const next=current();if(!next||identity!==next){clear();identity=next;}render();return Boolean(next);}
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
