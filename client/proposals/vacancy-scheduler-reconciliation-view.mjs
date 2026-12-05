// Inactive, review-only workspace. No admission release, execution or retry.
import {createVacancyImportAdminClient} from './vacancy-import-admin-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const valid=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join(',')==='invocationId,reviewId,startedAt'&&id(v.invocationId)&&id(v.reviewId)&&stamp(v.startedAt);
const same=(a,b)=>valid(a)&&valid(b)&&Object.keys(a).every(k=>a[k]===b[k]);
const labels={
 title:['Scheduler reconciliation review','ការពិនិត្យផ្ទៀងផ្ទាត់កាលវិភាគ','调度对账审核'],
 note:['Records historical evidence only. No admission release, execution or retry.','កត់ត្រាភស្តុតាងប្រវត្តិប៉ុណ្ណោះ។ មិនដោះសោ មិនដំណើរការ ឬសាកល្បងឡើងវិញទេ។','仅记录历史证据，不解除准入锁、不执行、不重试。'],
 invocation:['Invocation ID','លេខសម្គាល់ការដំណើរការ','调用 ID'],started:['Invocation start (UTC ISO timestamp)','ពេលចាប់ផ្តើម (UTC ISO)','调用开始时间（UTC ISO）'],reviewId:['Review ID','លេខសម្គាល់ការពិនិត្យ','审核 ID'],
 confirm:['Confirm recording independent review evidence only','បញ្ជាក់ការកត់ត្រាភស្តុតាងពិនិត្យឯករាជ្យប៉ុណ្ណោះ','仅确认记录独立审核证据'],submit:['Record review','កត់ត្រាការពិនិត្យ','记录审核'],lookup:['Check historical receipt','ពិនិត្យបង្កាន់ដៃប្រវត្តិ','查询历史回执'],
 invalid:['Enter an exact invocation reference and confirm the review.','បញ្ចូលលេខយោងត្រឹមត្រូវ និងបញ្ជាក់ការពិនិត្យ។','请输入准确的调用引用并确认审核。'],
 pending:['Checking…','កំពុងពិនិត្យ…','正在核对…'],blocked:['Local recovery storage unavailable; new reviews blocked.','មិនអាចប្រើកន្លែងរក្សាទុក។ រារាំងការពិនិត្យថ្មី។','本地恢复存储不可用，已禁止新审核。'],
 uncertain:['Review outcome unconfirmed. Check this exact receipt; do not resubmit.','លទ្ធផលមិនទាន់បញ្ជាក់។ ពិនិត្យបង្កាន់ដៃនេះ កុំផ្ញើឡើងវិញ។','审核结果未确认，请查询此确切回执，勿重新提交。'],
 submitted:['Review recorded. Check the historical receipt before further reviews.','បានកត់ត្រា។ ពិនិត្យបង្កាន់ដៃប្រវត្តិ មុនពិនិត្យបន្ត។','审核已记录，请先核对历史回执再继续。'],
 absent:['No matching receipt observed. This does not authorize retry or release.','មិនឃើញបង្កាន់ដៃត្រូវគ្នា។ មិនអនុញ្ញាតឱ្យសាកល្បងឡើងវិញ ឬដោះសោទេ។','未观察到匹配回执，不授权重试或解锁。'],
 recorded:['Historical audit recorded; admission release not authorized.','បានកត់ត្រាប្រវត្តិ។ មិនអនុញ្ញាតឱ្យដោះសោទេ។','历史审核已记录，未授权解除准入。'],
 error:['Receipt unavailable.','មិនអាចផ្ទុកបង្កាន់ដៃ។','回执不可用。'],
 reviewedAt:['Reviewed (UTC)','ពេលពិនិត្យ (UTC)','审核时间（UTC）'],terminatedAt:['Termination attested (UTC)','ពេលបញ្ជាក់បញ្ចប់ (UTC)','终止证明时间（UTC）'],observedAt:['Observed (UTC)','ពេលសង្កេត (UTC)','观察时间（UTC）'],digest:['Evidence SHA-256','SHA-256 ភស្តុតាង','证据 SHA-256'],recordedCount:['Recorded sources','ប្រភពបានកត់ត្រា','已记录来源'],emptyCount:['Empty sources','ប្រភពទទេ','空来源']
};
export function startVacancySchedulerReconciliation({enabled=false,allowReview=false,allowReceipt=false,reviewerId=null,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,makeId=()=>globalThis.crypto.randomUUID(),getStorage=()=>globalThis.localStorage,getLocks=()=>globalThis.navigator?.locks}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function'||!id(reviewerId))throw Error('Reconciliation workspace unavailable');
 const request=createVacancyImportAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 const writeEnabled=allowReview===true&&allowReceipt===true;
 let dead=false,identity=null,revision=0,pending=null,uncertain=null,blocked=false,result=null,status='',draft={invocationId:'',startedAt:'',reviewId:''};
 const current=()=>{const s=getSession();return !dead&&s?.owner===reviewerId&&s.verifiedAdmin===true&&Number.isSafeInteger(s.generation)&&s.generation>=0?reviewerId+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-CN','zh-Hans','zh-TW','zh-Hant'].includes(getLocale())?2:0]??k;
 const node=(tag,v)=>{const n=document.createElement(tag);if(v!==undefined)n.textContent=String(v);return n;};
 const storageKey='pkaajobs:scheduler-reconciliation-pending:v1:'+reviewerId;
 function read(){const raw=getStorage().getItem(storageKey);if(raw===null)return null;if(typeof raw!=='string'||raw.length>512)throw Error('Invalid recovery reference');const ref=JSON.parse(raw);if(!valid(ref))throw Error('Invalid recovery reference');return ref;}
 function restore(){if(allowReceipt!==true)return;try{const ref=read();blocked=false;if(ref){uncertain=ref;status='uncertain';}}catch{blocked=true;status='blocked';}}
 function reserve(ref){if(!valid(ref)||read()!==null)throw Error('Recovery unavailable');getStorage().setItem(storageKey,JSON.stringify(ref));if(!same(read(),ref))throw Error('Recovery reference unconfirmed');}
 function remove(ref){if(!same(read(),ref))throw Error('Recovery reference changed');getStorage().removeItem(storageKey);if(read()!==null)throw Error('Recovery reference not cleared');}
 // Serialize every recovery-storage mutation across cooperating same-origin tabs.
 async function locked(fresh,mutate){
  const locks=getLocks();if(typeof locks?.request!=='function')throw Error('Recovery lock unavailable');
  let completed=false;
  await locks.request(storageKey,{mode:'exclusive',ifAvailable:true},lock=>{
   if(!lock||!fresh())throw Error('Recovery lock unavailable');
   mutate();completed=true;
  });
  if(!completed||!fresh())throw Error('Recovery lock not confirmed');
 }
 function clear(){pending?.abort();pending=null;uncertain=null;blocked=false;result=null;status='';draft={invocationId:'',startedAt:'',reviewId:''};}
 function render(){
  const frame=++revision;root.replaceChildren();if(!identity||current()!==identity)return;
  const owner=identity,live=()=>!dead&&frame===revision&&current()===owner&&identity===owner;
  const button=(k,fn,disabled=false)=>{const b=node('button',tr(k));b.type='button';b.disabled=disabled;b.addEventListener('click',()=>{if(live()&&!b.disabled)fn();});return b;};
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const detailsRoot=node('section');let confirmation=null;
  // Keep the write-block reason visible even while editing or reading historical receipts.
  if(blocked){const warning=node('p',tr('blocked'));warning.setAttribute('role','alert');root.append(warning);}
  const msg=node('p',status&&status!=='blocked'?tr(status):'');msg.setAttribute('role','status');root.append(msg);
  if(uncertain){
   root.append(node('p',uncertain.invocationId),node('p',uncertain.startedAt),node('p',uncertain.reviewId));
   if(allowReceipt===true)root.append(button('lookup',()=>lookup(uncertain,true),Boolean(pending)));
  }else{
   for(const [key,label] of [['invocationId','invocation'],['startedAt','started'],['reviewId','reviewId']]){
    const field=node('input');field.type='text';field.maxLength=key==='startedAt'?24:36;field.value=draft[key];field.disabled=Boolean(pending);
    const l=node('label',tr(label)+' ');l.append(field);root.append(l);
    field.addEventListener('input',()=>{if(live()&&!pending){draft={...draft,[key]:field.value};if(confirmation)confirmation.checked=false;result=null;status='';msg.textContent='';detailsRoot.replaceChildren();}});
   }
   if(writeEnabled&&!blocked){
    confirmation=node('input');confirmation.type='checkbox';confirmation.disabled=Boolean(pending);const l=node('label',tr('confirm')+' ');l.append(confirmation);root.append(l);
    root.append(button('submit',()=>submit(confirmation.checked===true),Boolean(pending)));
   }
   if(allowReceipt===true)root.append(button('lookup',()=>lookup({...draft},false),Boolean(pending)));
  }
  if(result?.status==='review-recorded'&&result.historicalOnly===true){
   const details=node('dl');for(const [k,v] of [['reviewId',result.reviewId],['reviewedAt',result.reviewedAt],['terminatedAt',result.terminatedAt],['observedAt',result.observedAt],['digest',result.evidenceDigest],['recordedCount',result.recordedCount],['emptyCount',result.emptyCount]])details.append(node('dt',tr(k)),node('dd',v));detailsRoot.append(details);
  }
  root.append(detailsRoot);
 }
 async function submit(confirmed){
  if(!writeEnabled||pending||uncertain||blocked||!identity||current()!==identity)return;
  const ref={...draft};
  if(!confirmed||!id(ref.invocationId)||!stamp(ref.startedAt)){status='invalid';render();return;}
  result=null;const c=new AbortController(),owner=identity;pending=c;status='pending';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{ref.reviewId=makeId();if(!valid(ref))throw Error('Invalid review identity');await locked(fresh,()=>reserve(ref));}
  catch{if(fresh()){pending=null;restore();if(!uncertain){blocked=true;status='blocked';}render();}return;}
  if(!fresh())return;
  uncertain=ref;render();
  try{await request('schedulerReconciliationReview',{...ref,confirmation:true},c.signal);if(fresh())status='submitted';}
  catch{if(fresh())status='uncertain';}
  finally{if(fresh()){pending=null;render();}}
 }
 async function lookup(ref,recovery){
  if(allowReceipt!==true||pending||!identity||current()!==identity)return;
  if(!valid(ref)||recovery&&!same(uncertain,ref)){status='invalid';render();return;}
  const c=new AbortController(),owner=identity;pending=c;result=null;status='pending';render();
  const fresh=()=>pending===c&&current()===owner&&!c.signal.aborted;
  try{
   const r=await request('schedulerReconciliationReceipt',ref,c.signal);if(!fresh())return;
   if(r.status==='review-recorded'){
    if(recovery){await locked(fresh,()=>remove(ref));if(!fresh())return;uncertain=null;blocked=false;draft={...ref};}
    result=r;status='recorded';
   }else status='absent';
  }catch{if(fresh())status=recovery?'uncertain':'error';}
  finally{if(fresh()){pending=null;render();}}
 }
 function sync(){const next=current();if(next!==identity||!next){clear();identity=next;if(next)restore();}render();return Boolean(next);}
 function destroy(){dead=true;clear();identity=null;render();}
 sync();return Object.freeze({sync,destroy});
}
