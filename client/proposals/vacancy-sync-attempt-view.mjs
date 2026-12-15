// Inactive owner-scoped attempt monitor. Explicit recovery only; no retries.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(v);
const instant=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,23)===v.slice(0,23);
const states=['reserved','uncertain','recorded','empty'],filters=['unresolved','all',...states];
const outcomes=['pending-review','duplicate','conflict-review','possible-duplicate-review','rejected'];
const labels={
 title:['Synchronization attempts','ការសាកល្បងសមកាលកម្ម','同步尝试'],note:['Your recorded attempts only. An unresolved reservation remains locked. No automatic retry or publication.','បង្ហាញតែការសាកល្បងរបស់អ្នក។ ការកក់មិនទាន់ដោះស្រាយនៅតែជាប់សោ។ មិនសាកល្បង ឬផ្សព្វផ្សាយដោយស្វ័យប្រវត្តិទេ។','仅显示您自己的尝试。未解决的预留保持锁定，不自动重试或发布。'],
 source:['Source ID (optional)','លេខសម្គាល់ប្រភព (ជាជម្រើស)','来源编号（可选）'],state:['State','ស្ថានភាព','状态'],unresolved:['Unresolved','មិនទាន់ដោះស្រាយ','未解决'],all:['All attempts','ការសាកល្បងទាំងអស់','全部尝试'],reserved:['Reserved','បានកក់','已预留'],uncertain:['Uncertain','មិនទាន់បញ្ជាក់','不确定'],recorded:['Recorded','បានកត់ត្រា','已记录'],empty:['Empty','ទទេ','空结果'],load:['Load attempts','ផ្ទុកការសាកល្បង','加载尝试'],next:['Next page','ទំព័របន្ទាប់','下一页'],summary:['Current page counts','ចំនួនទំព័របច្ចុប្បន្ន','当前页计数'],
 started:['Started (UTC)','ចាប់ផ្តើម (UTC)','开始 (UTC)'],finished:['Finished (UTC)','បញ្ចប់ (UTC)','完成 (UTC)'],held:['Reservation held','ការកក់នៅតែជាប់សោ','预留仍锁定'],released:['Terminal state recorded','បានកត់ត្រាស្ថានភាពចុងក្រោយ','已记录终态'],
 recover:['Reconcile attempt','ផ្ទៀងផ្ទាត់ការសាកល្បង','核对尝试'],confirm:['Confirm recovery of this exact attempt','បញ្ជាក់ការផ្ទៀងផ្ទាត់ការសាកល្បងនេះ','确认核对该尝试'],execute:['Confirm reconciliation','បញ្ជាក់ការផ្ទៀងផ្ទាត់','确认核对'],cancel:['Cancel','បោះបង់','取消'],loading:['Loading…','កំពុងផ្ទុក…','加载中…'],error:['Request unavailable. Refresh before taking another action.','មិនអាចស្នើបាន។ សូមផ្ទុកឡើងវិញមុនធ្វើសកម្មភាពផ្សេង។','请求不可用，请刷新后再操作。'],none:['No matching attempts on this page.','គ្មានការសាកល្បងនៅទំព័រនេះ។','本页没有匹配的尝试。'],resolved:['Completion confirmed. Refresh the attempt directory.','បានបញ្ជាក់ការបញ្ចប់។ សូមផ្ទុកបញ្ជីឡើងវិញ។','已确认完成，请刷新尝试目录。'],blocked:['Completion not confirmed. Reservation may remain held; no retry authorized.','មិនទាន់បញ្ជាក់ការបញ្ចប់។ ការកក់អាចនៅតែជាប់សោ។ មិនអនុញ្ញាតឱ្យសាកល្បងឡើងវិញទេ។','未确认完成，预留可能仍锁定，不允许重试。'],
 'pending-review':['Pending review','រង់ចាំពិនិត្យ','待审核'],duplicate:['Exact duplicate','ស្ទួន','完全重复'],'conflict-review':['Conflict','ទំនាស់','冲突'],'possible-duplicate-review':['Possible duplicate','អាចស្ទួន','可能重复'],rejected:['Rejected','បដិសេធ','已拒绝']
};
export function validateAttemptPage(p,f){
 if(p?.scope!=='own-durable-sync-attempts'||p.publicationEnabled!==false||p.retryAuthorized!==false||p.sourceId!==f.sourceId||p.state!==f.state||!Array.isArray(p.records)||p.records.length>f.limit)throw Error('Invalid directory');
 let prev=f.cursor;const pageCounts=Object.fromEntries(states.map(k=>[k,0]));
 const records=p.records.map(r=>{
  if(!id(r?.batchId)||!source(r.sourceId)||f.sourceId!==null&&r.sourceId!==f.sourceId||!states.includes(r.state)||!instant(r.startedAt)||prev&&(r.startedAt>prev.startedAt||r.startedAt===prev.startedAt&&r.batchId>=prev.batchId))throw Error('Invalid attempt');
  const held=['reserved','uncertain'].includes(r.state);
  if(f.state==='unresolved'&&!held||!['all','unresolved'].includes(f.state)&&r.state!==f.state||r.reservationHeld!==held||r.retryAuthorized!==false||(held?r.finishedAt!==null:!instant(r.finishedAt)||r.finishedAt<r.startedAt))throw Error('Invalid state');
  prev={startedAt:r.startedAt,batchId:r.batchId};pageCounts[r.state]++;
  return {sourceId:r.sourceId,batchId:r.batchId,state:r.state,startedAt:r.startedAt,finishedAt:r.finishedAt,reservationHeld:held};
 });
 if(states.some(k=>p.pageCounts?.[k]!==pageCounts[k]))throw Error('Invalid totals');
 if(p.nextCursor!==null&&(records.length!==f.limit||p.nextCursor?.startedAt!==prev?.startedAt||p.nextCursor?.batchId!==prev?.batchId))throw Error('Invalid cursor');
 return {records,pageCounts,nextCursor:p.nextCursor===null?null:{startedAt:prev.startedAt,batchId:prev.batchId}};
}
export function startVacancySyncAttempts({enabled=false,allowRecovery=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function')throw Error('Attempt workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let dead=false,identity=null,pending=null,busy=false,renderRevision=0,filter={sourceId:null,state:'unresolved',cursor:null,limit:25},page=null,chosen=null,result=null,status='';
 const current=()=>{const s=getSession();return !dead&&id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};

 function clear(){pending?.abort();pending=null;busy=false;filter={sourceId:null,state:'unresolved',cursor:null,limit:25};page=null;chosen=null;result=null;status='';}
 function sync(){const next=current();if(next!==identity||!next){clear();identity=next;}render();return Boolean(next);}
 function render(){
  const revision=++renderRevision;
  root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity,live=()=>!dead&&revision===renderRevision&&identity===owner&&current()===owner;
  const button=(k,fn,disabled=false)=>{const b=node('button',tr(k));b.type='button';b.disabled=disabled;b.addEventListener('click',()=>{if(live()&&!b.disabled)fn();});return b;};
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const src=node('input');src.type='text';src.value=filter.sourceId??'';src.disabled=busy;src.maxLength=100;
  const sl=node('label',tr('source')+' ');sl.append(src);
  const select=node('select');for(const k of filters){const o=node('option',tr(k));o.value=k;select.append(o);}select.value=filter.state;select.disabled=busy;
  const st=node('label',tr('state')+' ');st.append(select);
  const capture=()=>({sourceId:src.value||null,state:select.value,cursor:null,limit:25});
  const next=button('next',()=>{if(page?.nextCursor)load({...filter,cursor:page.nextCursor});},busy||!page?.nextCursor);
  root.append(sl,st,button('load',()=>load(capture()),busy),next);
  const results=node('section');root.append(results);
  const changed=()=>{if(!live()||busy)return;filter=capture();page=null;chosen=null;result=null;status='';results.replaceChildren();next.disabled=true;};
  src.addEventListener('input',changed);select.addEventListener('change',changed);
  const msg=node('p',status?tr(status):'');msg.setAttribute('role','status');results.append(msg);
  if(result){results.append(node('p',result.sourceId+' / '+result.batchId));if(result.counts){const dl=node('dl');for(const k of outcomes)dl.append(node('dt',tr(k)),node('dd',result.counts[k]));results.append(dl);}}
  if(page){
   results.append(node('h4',tr('summary')));const dl=node('dl');for(const k of states)dl.append(node('dt',tr(k)),node('dd',page.pageCounts[k]));results.append(dl);
   if(!page.records.length)results.append(node('p',tr('none')));
   for(const r of page.records){const card=node('section');card.append(node('h4',r.sourceId),node('p',r.batchId),node('p',tr(r.state)),node('p',tr('started')+': '+r.startedAt),node('p',r.finishedAt?tr('finished')+': '+r.finishedAt:tr('held')));
    if(allowRecovery===true&&r.reservationHeld)card.append(button('recover',()=>{if(!busy&&current()===identity&&page?.records.includes(r)){chosen=r;render();}},busy||Boolean(chosen)));
    results.append(card);
   }
  }
  if(chosen){const target=chosen,form=node('section'),check=node('input');check.type='checkbox';const label=node('label',tr('confirm'));label.append(check);
   const submit=button('execute',()=>{if(check.checked&&chosen===target&&!busy&&current()===identity)recover(target);},true);
   check.addEventListener('change',()=>{if(live())submit.disabled=!check.checked;});
   form.append(node('p',target.sourceId+' / '+target.batchId),label,submit,button('cancel',()=>{chosen=null;render();}));results.append(form);
  }
 }
 async function perform(kind,input,done){
  if(busy||!identity||current()!==identity)return;
  const before=identity,controller=new AbortController();pending=controller;busy=true;status='loading';render();
  const fresh=()=>pending===controller&&current()===before&&!controller.signal.aborted;
  try{const r=await request(kind,input,controller.signal);if(fresh())done(r);}catch{if(fresh()){page=null;chosen=null;result=null;status='error';}}
  finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function load(f){if(busy||current()!==identity)return;filter=f;page=null;chosen=null;result=null;if(f.sourceId!==null&&!source(f.sourceId)||!filters.includes(f.state)){status='error';render();return;}return perform('feedAttempts',f,p=>{page=validateAttemptPage(p,f);status='';});}
 function recover(r){if(allowRecovery!==true||!r.reservationHeld||chosen!==r||busy||current()!==identity)return;chosen=null;page=null;result=null;return perform('feedRecovery',{batchId:r.batchId,sourceId:r.sourceId,confirmation:true},v=>{result=v;status=v.reservationResolved?'resolved':'blocked';});}
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
