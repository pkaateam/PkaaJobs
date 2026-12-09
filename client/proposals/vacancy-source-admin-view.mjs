// Inactive source workspace. Explicit host action gates; no feed retrieval.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const active=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
const originValid=v=>{try{const u=new URL(v);return typeof v==='string'&&v.length<=253&&u.origin===v&&u.protocol==='https:';}catch{return false;}};
const labels={
 historyExport:['Export fresh audit page CSV','នាំចេញទំព័រប្រវត្តិ CSV ថ្មី','导出最新审计页 CSV'],historyExported:['Private historical page download requested. Not a complete audit or current permission proof.','បានស្នើទាញយកទំព័រប្រវត្តិឯកជន។ មិនមែនជាប្រវត្តិពេញលេញ ឬភស្តុតាងសិទ្ធិបច្ចុប្បន្នទេ។','已请求下载私有历史页。并非完整审计或当前授权证明。'],

 historyFrom:['Recorded from (UTC)','កត់ត្រាចាប់ពី (UTC)','记录开始日期 (UTC)'],historyThrough:['Recorded through (UTC)','កត់ត្រាដល់ (UTC)','记录截止日期 (UTC)'],
 history:['Renewal audit history','ប្រវត្តិត្រួតពិនិត្យការបន្តសិទ្ធិ','续期审计历史'],historyNote:['Your recorded renewal events only. Historical dates do not establish current permission or authorize activation.','ប្រវត្តិបន្តសិទ្ធិរបស់អ្នកប៉ុណ្ណោះ។ កាលបរិច្ឆេទចាស់មិនបញ្ជាក់សិទ្ធិបច្ចុប្បន្ន ឬអនុញ្ញាតឱ្យបើកប្រើទេ។','仅显示自己的续期记录。历史日期不代表当前授权，也不允许启用。'],historyLoad:['Load renewal history','ផ្ទុកប្រវត្តិបន្តសិទ្ធិ','加载续期历史'],historyNext:['Next renewal history page','ទំព័រប្រវត្តិបន្ទាប់','下一页续期历史'],historyEmpty:['No matching renewal events.','មិនមានប្រវត្តិបន្តសិទ្ធិត្រូវគ្នា។','没有匹配的续期事件。'],historyDate:['Recorded at (UTC)','បានកត់ត្រានៅ (UTC)','记录时间 (UTC)'],

 storage:['Renewal recovery storage unavailable. Changes blocked.','មិនអាចរក្សាទុកលេខយោងបន្តសិទ្ធិ។ បានរារាំងការផ្លាស់ប្តូរ។','续期恢复存储不可用，已阻止变更。'],
 audit:['Check renewal receipt','ពិនិត្យបង្កាន់ដៃបន្តសិទ្ធិ','核对续期回执'],auditRecorded:['Historical renewal confirmed. Reload current source configuration before any change.','បានបញ្ជាក់ប្រវត្តិបន្តសិទ្ធិ។ សូមផ្ទុកការកំណត់ប្រភពបច្ចុប្បន្នមុនផ្លាស់ប្តូរ។','历史续期已确认，变更前请重新加载当前来源配置。'],
 renew:['Renew disabled source permission','បន្តសិទ្ធិប្រភពដែលបានបិទ','续期已停用来源的权限'],renewNote:['Both import and retrieval must remain disabled. New evidence will be independently verified. Renewal does not enable either gate.','ការនាំចូល និងការទាញយកត្រូវតែបិទ។ ភស្តុតាងថ្មីត្រូវផ្ទៀងផ្ទាត់ដោយឯករាជ្យ។ ការបន្តសិទ្ធិមិនបើកការនាំចូល ឬការទាញយកទេ។','导入和获取必须保持停用。新证据须独立核实，续期不会启用任一功能。'],expectedThrough:['Current permission through (UTC)','សិទ្ធិបច្ចុប្បន្នដល់ (UTC)','当前授权截止 (UTC)'],renewed:['Renewal recorded. Source and retrieval remain disabled at renewal; reload before any other action.','បានកត់ត្រាការបន្តសិទ្ធិ។ ប្រភព និងការទាញយកនៅតែបិទពេលបន្ត។ សូមផ្ទុកឡើងវិញ។','续期已记录，续期时来源和获取仍停用；其他操作前请刷新。'],
 title:['Recruitment sources','ប្រភពការងារ','招聘来源'],note:['Configured status is not independent proof of permission. Activation requires server verification; no feed retrieval or publication.','ស្ថានភាពកំណត់មិនមែនជាភស្តុតាងអនុញ្ញាតឯករាជ្យទេ។ ត្រូវផ្ទៀងផ្ទាត់មុនបើកប្រើ។ មិនទាញយក ឬផ្សព្វផ្សាយទេ។','配置状态并非独立授权证明。启用需要服务器验证；不抓取或发布职位。'],
 load:['Load sources','ផ្ទុកប្រភព','加载来源'],next:['Next page','ទំព័របន្ទាប់','下一页'],asOf:['As of (UTC)','គិតត្រឹម (UTC)','截至 (UTC)'],register:['Register disabled source','ចុះឈ្មោះប្រភពបិទ','登记停用来源'],enable:['Enable imports','បើកការនាំចូល','启用导入'],disable:['Disable imports','បិទការនាំចូល','停用导入'],
 sourceId:['Source ID','លេខសម្គាល់ប្រភព','来源编号'],origin:['HTTPS origin','ប្រភព HTTPS','HTTPS 来源'],permissionReference:['Permission evidence reference','លេខយោងភស្តុតាងអនុញ្ញាត','授权证据编号'],permissionThrough:['Permission through (UTC)','អនុញ្ញាតដល់ (UTC)','授权截止 (UTC)'],confirm:['Confirm this source change','បញ្ជាក់ការផ្លាស់ប្តូរប្រភព','确认来源变更'],record:['Record change','កត់ត្រាការផ្លាស់ប្តូរ','记录变更'],cancel:['Cancel','បោះបង់','取消'],
 'configured-enabled':['Configured enabled','បានកំណត់ឱ្យបើក','已配置启用'],'expiring-soon':['Expires within 30 days','ផុតកំណត់ក្នុង ៣០ ថ្ងៃ','30 天内到期'],expired:['Expired','ផុតកំណត់','已过期'],disabled:['Disabled','បិទ','已停用'],
 feed:['Feed configured','បានកំណត់ប្រភពទិន្នន័យ','已配置数据源'],retrieval:['Retrieval configured','បានកំណត់ការទាញយក','已配置获取'],yes:['Yes','បាទ/ចាស','是'],no:['No','ទេ','否'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],error:['Source request unavailable.','មិនអាចស្នើប្រភព។','来源请求不可用。'],recorded:['Change recorded. Reload source directory.','បានកត់ត្រា។ សូមផ្ទុកបញ្ជីប្រភពឡើងវិញ។','变更已记录，请重新加载目录。'],uncertain:['Change unconfirmed. Do not retry; reconcile the event reference. Further changes blocked in this session.','ការផ្លាស់ប្តូរមិនទាន់បញ្ជាក់។ កុំសាកល្បងម្តងទៀត។ សូមផ្ទៀងផ្ទាត់លេខយោង។','变更未确认，请勿重试；核对事件编号。本会话阻止进一步变更。'],empty:['No sources recorded.','មិនមានប្រភព។','没有来源记录。']
};
export function validateSourcePage(p,cursor=null,limit=25){
 if(p?.scope!=='private-source-configuration'||p.publicationEnabled!==false||p.expiryWarningDays!==30||!day(p.asOf)||!Array.isArray(p.records)||p.records.length>limit)throw Error('Invalid directory');
 const cutoff=new Date(Date.parse(p.asOf)+30*86400000).toISOString().slice(0,10);let prev=cursor;
 const records=p.records.map(r=>{
  if(!source(r?.sourceId)||prev!==null&&r.sourceId<=prev||!originValid(r.origin)||!day(r.permissionThrough)||typeof r.importAllowed!=='boolean'||typeof r.feedConfigured!=='boolean'||typeof r.retrievalConfigured!=='boolean'||!r.feedConfigured&&r.retrievalConfigured||r.permissionIndependentlyVerified!==false)throw Error('Invalid source');
  const status=r.permissionThrough<p.asOf?'expired':!r.importAllowed?'disabled':r.permissionThrough<=cutoff?'expiring-soon':'configured-enabled';if(r.permissionStatus!==status)throw Error('Invalid status');prev=r.sourceId;
  return {sourceId:r.sourceId,origin:r.origin,permissionThrough:r.permissionThrough,importAllowed:r.importAllowed,permissionStatus:status,feedConfigured:r.feedConfigured,retrievalConfigured:r.retrievalConfigured};
 });
 if(p.nextCursor!==null&&(records.length!==limit||p.nextCursor!==prev))throw Error('Invalid cursor');
 return {asOf:p.asOf,records,nextCursor:p.nextCursor};
}
// Export one freshly authorized page, never imply a full history or permission proof.
export function buildRenewalHistoryCsv(page){
 if(!page||!Array.isArray(page.records)||page.records.length>25||page.sourceId!==null&&!source(page.sourceId))throw Error('Invalid history export');
 const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
 if((page.from!==undefined||page.through!==undefined)&&(!day(page.from)||!day(page.through)||page.from>page.through||(Date.parse(page.through)-Date.parse(page.from))/86400000>365))throw Error('Invalid history export range');
 const rows=page.records.map(r=>{
  if(!source(r?.sourceId)||page.sourceId!==null&&r.sourceId!==page.sourceId||!id(r.eventId)||!day(r.expectedThrough)||!day(r.permissionThrough)||r.permissionThrough<=r.expectedThrough||!instant(r.createdAt)||page.from&&(r.createdAt.slice(0,10)<page.from||r.createdAt.slice(0,10)>page.through))throw Error('Invalid history export record');
  return ['historical-page-only',page.sourceId??'all',page.from??'',page.through??'',r.sourceId,r.eventId,r.expectedThrough,r.permissionThrough,r.createdAt];
 });
 const cell=v=>{let s=String(v);if(/^[\s\u0000-\u001f]*[=+\-@]/u.test(s)||/^[\t\r\n]/u.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};
 const csv=[['scope','source_filter','from_utc','through_utc','source_id','event_id','prior_permission_through','renewed_permission_through','recorded_at_utc'],...rows].map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n';
 return {filename:'pkaajobs-renewal-audit-page.csv',csv};
}
function downloadRenewalCsv(document,file){
 if(!document.body||typeof globalThis.URL?.createObjectURL!=='function'||typeof globalThis.Blob!=='function')throw Error('Download unavailable');
 const url=globalThis.URL.createObjectURL(new Blob([file.csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');
 try{a.href=url;a.download=file.filename;a.rel='noopener noreferrer';a.hidden=true;document.body.append(a);a.click();}
 finally{try{a.remove();}finally{globalThis.setTimeout(()=>globalThis.URL.revokeObjectURL(url),1000);}}
}
export function startVacancySourceAdmin({enabled=false,allowRegister=false,allowEnable=false,allowDisable=false,allowRenewal=false,allowRenewalAudit=false,allowRenewalHistory=false,allowRenewalExport=false,persistentRenewalRecovery=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,makeId=()=>globalThis.crypto.randomUUID(),getStorage=()=>globalThis.localStorage,download= file=>downloadRenewalCsv(document,file)}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function'||typeof makeId!=='function')throw Error('Source workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 const gates={register:allowRegister===true,enable:allowEnable===true,disable:allowDisable===true,renew:allowRenewal===true,audit:allowRenewalAudit===true,history:allowRenewalHistory===true,export:allowRenewalExport===true};
 let dead=false,identity=null,pending=null,busy=false,renderRevision=0,page=null,selection=null,uncertain=null,receipt=null,status='',storageBlocked=false,historyPage=null,historySource='',historyFrom='',historyThrough='',historyCursor=null;
 const current=()=>{const s=getSession();return !dead&&active(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
 const button=(key,fn,disabled=false)=>{const b=node('button',tr(key));b.type='button';b.disabled=disabled;const revision=renderRevision,owner=identity;b.addEventListener('click',()=>{if(!dead&&!b.disabled&&revision===renderRevision&&owner===identity&&current()===owner)fn();});return b;};
 const persistent=persistentRenewalRecovery===true;
 const journalKey=()=> 'pkaajobs:source-renewal-pending:v1:'+getSession().owner;
 const exactRef=(v)=>v&&typeof v==='object'&&Object.keys(v).sort().join(',')==='eventId,expectedThrough,permissionThrough,sourceId'&&source(v.sourceId)&&id(v.eventId)&&day(v.expectedThrough)&&day(v.permissionThrough)&&v.permissionThrough>v.expectedThrough;
 const reference=({sourceId,eventId,expectedThrough,permissionThrough})=>({sourceId,eventId,expectedThrough,permissionThrough});
 const same=(a,b)=>a&&b&&['sourceId','eventId','expectedThrough','permissionThrough'].every(k=>a[k]===b[k]);
 function readJournal(){const raw=getStorage().getItem(journalKey());if(raw===null)return null;if(typeof raw!=='string'||raw.length>512)throw Error('Invalid renewal reference');const v=JSON.parse(raw);if(!exactRef(v))throw Error('Invalid renewal reference');return reference(v);}
 function restoreJournal(){if(!persistent)return;try{const saved=readJournal();storageBlocked=false;if(saved){uncertain={...saved,action:'renew'};status='uncertain';}}catch{storageBlocked=true;status='storage';}}
 function reserveJournal(v){if(!persistent)return;if(!gates.audit||!exactRef(v)||readJournal()!==null)throw Error('Renewal recovery unavailable');getStorage().setItem(journalKey(),JSON.stringify(v));if(!same(readJournal(),v))throw Error('Reference not confirmed');}
 function clearJournal(v){if(!persistent)return;if(!same(readJournal(),v))throw Error('Reference changed');getStorage().removeItem(journalKey());if(readJournal()!==null)throw Error('Reference not cleared');}
 function clear(){historyCursor=null;historyPage=null;historySource='';historyFrom='';historyThrough='';pending?.abort();pending=null;busy=false;page=null;selection=null;uncertain=null;receipt=null;status='';storageBlocked=false;}
 function sync(){const next=current();if(!next||next!==identity){clear();identity=next;if(next)restoreJournal();}render();return Boolean(next);}
 function render(){
  const revision=++renderRevision;root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity,live=()=>!dead&&revision===renderRevision&&identity===owner&&current()===owner;
  root.append(node('h3',tr('title')),node('p',tr('note')),button('load',()=>load(null),busy),button('next',()=>load(page.nextCursor),busy||!page?.nextCursor));
  if(gates.register)root.append(button('register',()=>choose({action:'register',sourceId:'',origin:'',permissionReference:'',permissionThrough:''}),busy||Boolean(uncertain)||storageBlocked));
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(receipt)root.append(node('p',receipt.sourceId+' / '+receipt.eventId+' / '+receipt.permissionThrough));
  if(uncertain){
   root.append(node('p',uncertain.sourceId+' / '+uncertain.eventId+' / '+tr(uncertain.action)));
   if(gates.audit&&uncertain.action==='renew'){
    const target=uncertain;root.append(button('audit',()=>{if(live()&&!busy&&uncertain===target)reconcileRenewal(target);},busy));
   }
  }
  if(gates.history){
   const section=node('section');section.append(node('h4',tr('history')),node('p',tr('historyNote')));
   const input=node('input');input.type='text';input.maxLength=100;input.value=historySource;input.disabled=busy;
   const label=node('label',tr('sourceId')+' ');label.append(input);section.append(label);
   const records=node('div');
   const next=button('historyNext',()=>loadHistory(historySource,historyPage.nextCursor),busy||!historyPage?.nextCursor);
   input.addEventListener('input',()=>{if(live()&&!busy){historySource=input.value;historyPage=null;records.replaceChildren();next.disabled=true;}});
      for(const [key,value,set] of [['historyFrom',historyFrom,v=>historyFrom=v],['historyThrough',historyThrough,v=>historyThrough=v]]){
    const date=node('input');date.type='date';date.value=value;date.disabled=busy;
    date.addEventListener('input',()=>{if(live()&&!busy){set(date.value);historyPage=null;records.replaceChildren();next.disabled=true;}});
    const dateLabel=node('label',tr(key)+' ');dateLabel.append(date);section.append(dateLabel);
   }
   section.append(button('historyLoad',()=>loadHistory(input.value,null),busy),next,records);
   if(historyPage){
    if(gates.export&&historyPage.records.length){const shown=historyPage;records.append(button('historyExport',()=>{if(live()&&historyPage===shown)loadHistory(historySource,historyCursor,true);},busy));}
    if(!historyPage.records.length)records.append(node('p',tr('historyEmpty')));
    for(const r of historyPage.records){const item=node('section');item.append(node('h4',r.sourceId),node('p',r.eventId),node('p',tr('expectedThrough')+': '+r.expectedThrough),node('p',tr('permissionThrough')+': '+r.permissionThrough),node('p',tr('historyDate')+': '+r.createdAt));records.append(item);}
   }
   root.append(section);
  }
  if(page){root.append(node('p',tr('asOf')+': '+page.asOf));if(!page.records.length)root.append(node('p',tr('empty')));
   for(const r of page.records){const card=node('section');card.append(node('h4',r.sourceId),node('p',r.origin),node('p',tr('permissionThrough')+': '+r.permissionThrough),node('p',tr(r.permissionStatus)),node('p',tr('feed')+': '+tr(r.feedConfigured?'yes':'no')),node('p',tr('retrieval')+': '+tr(r.retrievalConfigured?'yes':'no')));
    if(gates.enable&&!r.importAllowed&&r.permissionThrough>=page.asOf)card.append(button('enable',()=>choose({action:'enable',sourceId:r.sourceId}),busy||Boolean(uncertain)||storageBlocked));
    if(gates.disable&&r.importAllowed)card.append(button('disable',()=>choose({action:'disable',sourceId:r.sourceId}),busy||Boolean(uncertain)||storageBlocked));
    if(gates.renew&&!r.importAllowed&&!r.retrievalConfigured)card.append(button('renew',()=>choose({action:'renew',sourceId:r.sourceId,expectedThrough:r.permissionThrough,permissionReference:'',permissionThrough:''}),busy||Boolean(uncertain)||storageBlocked));
    root.append(card);
   }
  }
  if(selection){const selected=selection,form=node('section');form.append(node('h4',tr(selected.action)));
   const fields=selected.action==='register'?['sourceId','origin','permissionReference','permissionThrough']:selected.action==='renew'?['permissionReference','permissionThrough']:[];
   if(selected.action==='renew')form.append(node('p',selected.sourceId),node('p',tr('expectedThrough')+': '+selected.expectedThrough),node('p',tr('renewNote')));
   const inputs={};for(const k of fields){const input=node('input');input.type=k==='permissionThrough'?'date':'text';input.value=selected[k];if(k==='permissionReference')input.maxLength=200;input.disabled=busy;inputs[k]=input;const label=node('label',tr(k)+' ');label.append(input);form.append(label);}
   if(!fields.length)form.append(node('p',selected.sourceId));
   const check=node('input');check.type='checkbox';check.disabled=busy;const label=node('label',tr('confirm'));label.append(check);
   const submit=button('record',()=>{if(!check.checked||selection!==selected||busy||uncertain||current()!==identity)return;const values=Object.fromEntries(fields.map(k=>[k,inputs[k].value]));const data={...selected,...values,eventId:makeId(),confirmation:true};if(!id(data.eventId)||!source(data.sourceId)||data.action==='register'&&(!originValid(data.origin)||!day(data.permissionThrough)||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(data.permissionReference))){status='error';render();return;}if(data.action==='renew'&&(!page||!day(data.expectedThrough)||!day(data.permissionThrough)||data.permissionThrough<=data.expectedThrough||data.permissionThrough<page.asOf||!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(data.permissionReference))){status='error';render();return;}mutate(data);},true);
   check.addEventListener('change',()=>{if(live())submit.disabled=!check.checked||busy;});
   for(const input of Object.values(inputs))input.addEventListener('input',()=>{if(live()){check.checked=false;submit.disabled=true;}});
   form.append(label,submit,button('cancel',()=>{selection=null;render();},busy));root.append(form);
  }
 }
 function choose(v){if(!busy&&!uncertain&&!storageBlocked&&current()===identity&&gates[v.action]){selection=v;status='';render();}}
 async function perform(kind,input,success){if(busy||!identity||current()!==identity)return;const before=identity,controller=new AbortController();pending=controller;busy=true;status='loading';render();const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{const result=await request(kind,input,controller.signal);if(fresh())success(result);}catch{if(fresh()){if(kind==='sourceMutation'||kind==='sourceRenewal'){uncertain={sourceId:input.sourceId,eventId:input.eventId,action:kind==='sourceRenewal'?'renew':input.action,...(kind==='sourceRenewal'?{expectedThrough:input.expectedThrough,permissionThrough:input.permissionThrough}:{})};status='uncertain';}else status='error';page=null;selection=null;}}
  finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function load(cursor){selection=null;page=null;return perform('sources',{cursor,limit:25},p=>{page=validateSourcePage(p,cursor);status=storageBlocked?'storage':uncertain?'uncertain':'';});}
 function loadHistory(value,cursor,exporting=false){
  if(!gates.history||busy||current()!==identity)return;
  if(exporting&&(!gates.export||!historyPage||typeof download!=='function'))return;
  historySource=value;historyPage=null;historyCursor=cursor;selection=null;
  if(value!==''&&!source(value)){status='error';render();return;}
  if((historyFrom||historyThrough)&&(!day(historyFrom)||!day(historyThrough)||historyFrom>historyThrough||(Date.parse(historyThrough)-Date.parse(historyFrom))/86400000>365)){status='error';render();return;}
  return perform('renewalAudit',{mode:'history',sourceId:value||null,cursor,limit:25,...(historyFrom?{from:historyFrom,through:historyThrough}:{})},p=>{historyPage=p;status=storageBlocked?'storage':uncertain?'uncertain':'';if(exporting){download(buildRenewalHistoryCsv(p));status='historyExported';}});
 }
 function reconcileRenewal(target){
  if(!gates.audit||busy||current()!==identity||target!==uncertain||target.action!=='renew')return;
  const {sourceId,eventId,expectedThrough,permissionThrough}=target;
  return perform('renewalAudit',{mode:'receipt',sourceId,eventId,expectedThrough,permissionThrough},r=>{
   if(r.status==='recorded'){clearJournal(target);uncertain=null;receipt=r;page=null;selection=null;storageBlocked=false;status='auditRecorded';}else status='uncertain';
  });
 }
 function mutate(input){
  if(uncertain||storageBlocked||!gates[input.action]||busy||current()!==identity)return;
  if(persistent){try{if(readJournal()!==null){restoreJournal();selection=null;render();return;}}catch{storageBlocked=true;status='storage';selection=null;render();return;}}
  const renewal=input.action==='renew';selection=null;page=null;receipt=null;historyPage=null;
  if(renewal){const {action,...body}=input,v=reference(body);
   try{reserveJournal(v);}catch{restoreJournal();if(!uncertain){storageBlocked=true;status='storage';}render();return;}
   if(persistent)uncertain={...v,action:'renew'};
   return perform('sourceRenewal',body,r=>{clearJournal(v);uncertain=null;receipt=r;status='renewed';});
  }
  return perform('sourceMutation',input,()=>{status='recorded';});
 }
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
