// Inactive feed dashboard; caller syncs on auth/locale changes. No automatic retries.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
import {validateSourcePage} from './vacancy-source-admin-view.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const active=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const labels={
 title:['Authorized feed synchronization','សមកាលកម្មប្រភពដែលបានអនុញ្ញាត','授权来源同步'],
 note:['Only configured, independently authorized feeds may be retrieved. Private review only; no publication or automatic retry.','ទាញយកតែប្រភពដែលបានអនុញ្ញាត និងផ្ទៀងផ្ទាត់។ ពិនិត្យឯកជនប៉ុណ្ណោះ។ មិនផ្សព្វផ្សាយ ឬសាកល្បងឡើងវិញដោយស្វ័យប្រវត្តិទេ។','仅获取已配置且独立授权的数据源。仅私有审核，不发布或自动重试。'],
 load:['Load sources','ផ្ទុកប្រភព','加载来源'],next:['Next page','ទំព័របន្ទាប់','下一页'],
 register:['Register feed (disabled)','ចុះឈ្មោះប្រភពទិន្នន័យ (បិទ)','登记数据源（停用）'],enable:['Enable feed retrieval','បើកការទាញយក','启用获取'],disable:['Disable feed retrieval','បិទការទាញយក','停用获取'],sync:['Synchronize once','សមកាលកម្មម្តង','同步一次'],recover:['Reconcile saved reference','ផ្ទៀងផ្ទាត់លេខយោងដែលបានរក្សាទុក','核对已保存的引用'],receipt:['Check synchronization receipt','ពិនិត្យបង្កាន់ដៃសមកាលកម្ម','核对同步回执'],
 url:['Exact HTTPS feed URL','អាសយដ្ឋាន HTTPS ជាក់លាក់','准确的 HTTPS 数据源地址'],confirm:['Confirm this operation','បញ្ជាក់ប្រតិបត្តិការ','确认此操作'],submit:['Execute confirmed operation','អនុវត្តប្រតិបត្តិការដែលបានបញ្ជាក់','执行已确认操作'],cancel:['Cancel','បោះបង់','取消'],
 loading:['Request in progress…','កំពុងដំណើរការ…','请求处理中…'],recorded:['Operation confirmed. Reload sources.','បានបញ្ជាក់។ សូមផ្ទុកប្រភពឡើងវិញ។','操作已确认，请重新加载来源。'],empty:['Feed returned no vacancies. No batch recorded.','គ្មានការងារ។ មិនបានកត់ត្រាកញ្ចប់។','数据源无职位，未记录批次。'],
 uncertain:['Operation unconfirmed. Do not retry. Check the reference.','ប្រតិបត្តិការមិនទាន់បញ្ជាក់។ កុំសាកល្បងឡើងវិញ។','操作未确认，请勿重试；核对编号。'],notObserved:['No matching batch observed. Further reconciliation required.','មិនទាន់រកឃើញកញ្ចប់។ ត្រូវផ្ទៀងផ្ទាត់បន្ថែម។','未观察到匹配批次，需要进一步核对。'],error:['Request unavailable.','មិនអាចស្នើបាន។','请求不可用。'],storage:['Recovery storage unavailable. Synchronization blocked.','មិនអាចរក្សាទុកលេខយោង។ បានរារាំងសមកាលកម្ម។','恢复存储不可用，同步已阻止。'],
 'pending-review':['Pending review','រង់ចាំពិនិត្យ','待审核'],duplicate:['Exact duplicate','ស្ទួន','完全重复'],'conflict-review':['Conflict','ទំនាស់','冲突'],'possible-duplicate-review':['Possible duplicate','អាចស្ទួន','可能重复'],rejected:['Rejected','បដិសេធ','已拒绝']
};
export function startVacancyFeedAdmin({enabled=false,allowRegister=false,allowEnable=false,allowDisable=false,allowSync=false,allowReceipt=false,allowRecovery=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,makeId=()=>globalThis.crypto.randomUUID(),getStorage=()=>globalThis.localStorage}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function'||typeof makeId!=='function')throw Error('Feed workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 const gates={register:allowRegister===true,enable:allowEnable===true,disable:allowDisable===true,sync:allowSync===true&&allowReceipt===true,receipt:allowReceipt===true,recovery:allowRecovery===true};
 let dead=false,identity=null,pending=null,busy=false,page=null,selection=null,recovery=null,configUnknown=null,result=null,status='',storageBlocked=false,recoveryChosen=null,renderRevision=0;
 const current=()=>{const s=getSession();return !dead&&active(s)?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
 const button=(k,fn,disabled=false)=>{const b=node('button',tr(k));b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b;};
 const key=()=> 'pkaajobs:feed-sync-pending:v1:'+getSession().owner;
 function readJournal(){const raw=getStorage().getItem(key());if(raw===null)return null;if(typeof raw!=='string'||raw.length>256)throw Error('Invalid reference');const v=JSON.parse(raw);if(!id(v?.batchId)||!source(v?.sourceId)||Object.keys(v).sort().join(',')!=='batchId,sourceId')throw Error('Invalid reference');return v;}
 function same(a,b){return a?.batchId===b?.batchId&&a?.sourceId===b?.sourceId;}
 function restore(){try{recovery=readJournal();storageBlocked=false;if(recovery)status='uncertain';}catch{storageBlocked=true;status='storage';}}
 function reserve(v){if(readJournal()!==null)throw Error('Pending sync');getStorage().setItem(key(),JSON.stringify(v));if(!same(readJournal(),v))throw Error('Unconfirmed reference');}
 function clearRef(v){if(!same(readJournal(),v))throw Error('Changed reference');getStorage().removeItem(key());if(readJournal()!==null)throw Error('Reference not cleared');}
 function clear(){recoveryChosen=null;pending?.abort();pending=null;busy=false;page=null;selection=null;recovery=null;configUnknown=null;result=null;status='';storageBlocked=false;}
 function sync(){const next=current();if(!next||next!==identity){clear();identity=next;if(next)restore();}render();return Boolean(next);}
 function render(){
  const revision=++renderRevision;root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity,live=()=>!dead&&revision===renderRevision&&identity===owner&&current()===owner;
  root.append(node('h3',tr('title')),node('p',tr('note')),button('load',()=>load(null),busy),button('next',()=>load(page.nextCursor),busy||!page?.nextCursor));
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(recovery){
   root.append(node('p',recovery.sourceId+' / '+recovery.batchId));
   if(gates.receipt)root.append(button('receipt',()=>{if(live()){recoveryChosen=null;reconcile();}},busy));
   if(gates.recovery)root.append(button('recover',()=>{if(live()&&!busy){recoveryChosen=recovery;render();}},busy||Boolean(recoveryChosen)));
   if(recoveryChosen===recovery){
    const target=recovery,check=node('input');check.type='checkbox';
    const label=node('label',tr('confirm'));label.append(check);
    const submit=button('submit',()=>{if(live()&&check.checked&&recoveryChosen===target&&!busy)reconcileDurable(target);},true);
    check.addEventListener('change',()=>{if(live())submit.disabled=!check.checked;});
    const form=node('section');form.append(label,submit,button('cancel',()=>{if(live()){recoveryChosen=null;render();}}));root.append(form);
   }
  }
  if(configUnknown)root.append(node('p',configUnknown.sourceId+' / '+configUnknown.eventId));
  if(result){root.append(node('p',result.sourceId+' / '+(result.batchId??result.eventId)));if(result.counts){const dl=node('dl');for(const k of outcomes)dl.append(node('dt',tr(k)),node('dd',result.counts[k]));root.append(dl);}}
  if(page)for(const row of page.records){const card=node('section');card.append(node('h4',row.sourceId),node('p',row.origin),node('p',row.permissionThrough));
   const blocked=busy||Boolean(recovery)||Boolean(configUnknown),eligible=row.importAllowed&&row.permissionThrough>=page.asOf;
   if(gates.register&&!row.feedConfigured)card.append(button('register',()=>choose('register',row),blocked));
   if(gates.enable&&row.feedConfigured&&!row.retrievalConfigured&&eligible)card.append(button('enable',()=>choose('enable',row),blocked));
   if(gates.disable&&row.retrievalConfigured)card.append(button('disable',()=>choose('disable',row),blocked));
   if(gates.sync&&eligible&&row.retrievalConfigured)card.append(button('sync',()=>choose('sync',row),blocked||storageBlocked));
   root.append(card);
  }
  if(selection){const chosen=selection,form=node('section');form.append(node('h4',tr(chosen.action)),node('p',chosen.row.sourceId));let url;
   if(chosen.action==='register'){url=node('input');url.type='url';const label=node('label',tr('url')+' ');label.append(url);form.append(label);}
   const check=node('input');check.type='checkbox';const label=node('label',tr('confirm'));label.append(check);
   const submit=button('submit',()=>{if(!check.checked||chosen!==selection||busy||current()!==identity)return;const value=url?.value;if(url){try{const u=new URL(value);if(value.length>2048||u.href!==value||u.origin!==chosen.row.origin||u.search||u.hash||u.username||u.password)throw Error();}catch{status='error';render();return;}}execute(chosen,value);},true);
   check.addEventListener('change',()=>{submit.disabled=!check.checked;});url?.addEventListener('input',()=>{check.checked=false;submit.disabled=true;});
   form.append(label,submit,button('cancel',()=>{selection=null;render();}));root.append(form);
  }
 }
 function choose(action,row){if(!busy&&!recovery&&!configUnknown&&gates[action]&&current()===identity){selection={action,row};status='';render();}}
 async function perform(kind,input,success,failure){if(busy||!identity||current()!==identity)return;const before=identity,controller=new AbortController();pending=controller;busy=true;status='loading';render();const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{const r=await request(kind,input,controller.signal);if(fresh())success(r);}catch{if(fresh())failure();}finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function load(cursor){if(busy)return;selection=null;page=null;return perform('sources',{cursor,limit:25},p=>{page=validateSourcePage(p,cursor);status=recovery||configUnknown?'uncertain':storageBlocked?'storage':'';},()=>{status='error';});}
 function execute(chosen,url){if(!gates[chosen.action]||recovery||configUnknown||busy||current()!==identity)return;const sourceId=chosen.row.sourceId,ref=makeId();if(!id(ref))return;
  if(chosen.action==='sync'){
   if(storageBlocked)return;const v={sourceId,batchId:ref};try{reserve(v);}catch{selection=null;restore();if(!recovery){storageBlocked=true;status='storage';}render();return;}
   recovery=v;selection=null;page=null;result=null;
   return perform('feedSync',{...v,confirmation:true},r=>{if(r.status!=='recorded'&&r.status!=='empty')throw Error('Unconfirmed');clearRef(v);recovery=null;result=r;status=r.status;},()=>{status='uncertain';});
  }
  const input={sourceId,eventId:ref,action:chosen.action,confirmation:true,...(chosen.action==='register'?{feedUrl:url}:{})};
  selection=null;page=null;result=null;
  return perform('feedConfig',input,r=>{result=r;status='recorded';},()=>{configUnknown={sourceId,eventId:ref};status='uncertain';});
 }
 function reconcileDurable(v){
  if(!gates.recovery||!v||recovery!==v||recoveryChosen!==v||busy||current()!==identity)return;
  recoveryChosen=null;
  try{if(!same(readJournal(),v))throw Error('Changed reference');}catch{storageBlocked=true;status='storage';render();return;}
  return perform('feedRecovery',{...v,confirmation:true},r=>{
   if(r.reservationResolved===true&&(r.status==='recorded'||r.status==='empty')){
    clearRef(v);recovery=null;result=r;status=r.status;storageBlocked=false;
   }else status='notObserved';
  },()=>{status='uncertain';});
 }
 function reconcile(){if(!gates.receipt||!recovery||busy)return;const v=recovery;return perform('feedReceipt',v,r=>{if(r.status==='recorded'&&r.persisted){clearRef(v);recovery=null;result=r;status='recorded';}else status='notObserved';},()=>{status='uncertain';});}
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
