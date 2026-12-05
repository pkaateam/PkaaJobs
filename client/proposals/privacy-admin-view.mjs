// Explicitly mounted review-only privacy dashboard. No automatic activation.
import {createPrivacyAdminClient} from './privacy-admin-client.mjs';
const labels={
 title:['Privacy requests','សំណើឯកជនភាព','隐私请求'],note:['Review only. No account deletion.','សម្រាប់ពិនិត្យប៉ុណ្ណោះ។ មិនលុបគណនីទេ។','仅供审核，不删除账户。'],
 all:['All','ទាំងអស់','全部'],owner:['Account ID','លេខសម្គាល់គណនី','账户 ID'],request:['Request ID','លេខសម្គាល់សំណើ','请求 ID'],state:['Status','ស្ថានភាព','状态'],type:['Request type','ប្រភេទសំណើ','请求类型'],load:['Search','ស្វែងរក','搜索'],next:['Next page','ទំព័របន្ទាប់','下一页'],loading:['Loading…','កំពុងផ្ទុក…','正在加载…'],empty:['No matching requests.','មិនមានសំណើត្រូវគ្នា។','没有匹配的请求。'],error:['Request not confirmed. Refresh before retrying.','មិនបានបញ្ជាក់សំណើ។ សូមផ្ទុកឡើងវិញ។','请求未确认，请刷新后重试。'],recorded:['Review recorded.','បានកត់ត្រាការពិនិត្យ។','审核已记录。'],
 pending_review:['Pending review','រង់ចាំពិនិត្យ','待审核'],under_review:['Under review','កំពុងពិនិត្យ','审核中'],closed_without_action:['Closed without action','បិទដោយគ្មានសកម្មភាព','已关闭，未执行操作'],
 'account-erasure-review':['Account erasure review','ពិនិត្យសំណើលុបគណនី','账户删除审核'],'data-access-review':['Data access review','ពិនិត្យការចូលប្រើទិន្នន័យ','数据访问审核'],'data-correction-review':['Data correction review','ពិនិត្យការកែទិន្នន័យ','数据更正审核'],
 start:['Start review','ចាប់ផ្តើមពិនិត្យ','开始审核'],close:['Close without action','បិទដោយគ្មានសកម្មភាព','关闭，不执行操作'],withdrawn:['Withdrawn','បានដកសំណើ','已撤回'],not_eligible:['Not eligible','មិនមានសិទ្ធិ','不符合条件'],duplicate_request:['Duplicate request','សំណើស្ទួន','重复请求'],confirm:['Confirm review decision (no deletion)','បញ្ជាក់ការសម្រេចពិនិត្យ (មិនលុបទេ)','确认审核决定（不删除）'],submit:['Record decision','កត់ត្រាការសម្រេច','记录决定']
};
const states=['pending_review','under_review','closed_without_action'],types=['account-erasure-review','data-access-review','data-correction-review'];
const valid=s=>typeof s?.owner==='string'&&/^[0-9a-f-]{36}$/.test(s.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAdmin===true;
export function startPrivacyAdmin({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,makeId=()=>globalThis.crypto.randomUUID()}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,destroy:()=>{},reset:()=>{}});
 if(!root||typeof document?.createElement!=='function'||typeof makeId!=='function')throw Error('Privacy dashboard container unavailable');
 const request=createPrivacyAdminClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let destroyed=false,identity=null,pending=null,page=null,filter=null,selection=null,status='',busy=false;
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
 const button=(label,fn,disabled=false)=>{const b=node('button',tr(label));b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b;};
 const current=()=>{const s=getSession();return !destroyed&&valid(s)?s.owner+':'+s.generation:null;};
 const clear=()=>{pending?.abort();pending=null;page=null;filter=null;selection=null;status='';busy=false;};
 let ownerValue='',stateValue='',typeValue='';
 function reset(){clear();ownerValue=stateValue=typeValue='';render();}
 function sync(){const next=current();if(next!==identity||!next){identity=next;reset();}else render();return Boolean(next);}
 function render(){
  root.replaceChildren();if(!current()||identity!==current())return;
  root.append(node('h3',tr('title')),node('p',tr('note')));
  const form=node('div');
  const field=(key,el)=>{const l=node('label',tr(key)+' ');l.append(el);form.append(l);};
  const owner=node('input');owner.value=ownerValue;owner.maxLength=36;owner.disabled=busy;owner.addEventListener('input',()=>{ownerValue=owner.value;});field('owner',owner);
  const select=(key,values,value,change)=>{const s=node('select');for(const v of values){const o=node('option',tr(v||'all'));o.value=v;s.append(o);}s.value=value;s.disabled=busy;s.addEventListener('change',()=>change(s.value));field(key,s);};
  select('state',['',...states],stateValue,v=>stateValue=v);select('type',['',...types],typeValue,v=>typeValue=v);
  form.append(button('load',()=>load({ownerId:ownerValue.trim()||null,state:stateValue||null,type:typeValue||null,limit:25}),busy),button('next',()=>load({...filter,cursor:page.nextCursor}),busy||!page?.nextCursor));root.append(form);
  const message=node('p',status?tr(status):'');message.setAttribute('role','status');root.append(message);
  if(page)for(const r of page.records){
   const card=node('section'),dl=node('dl');
   for(const [key,value] of [['owner',r.ownerId],['request',r.requestId],['type',tr(r.type)],['state',tr(r.reviewState)]])dl.append(node('dt',tr(key)),node('dd',value));
   card.append(dl);
   if(r.reviewState==='pending_review')card.append(button('start',()=>choose(r,'under_review','review_started'),busy));
   if(r.reviewState!=='closed_without_action')for(const reason of ['withdrawn','not_eligible','duplicate_request'])card.append(button('close',()=>choose(r,'closed_without_action',reason),busy),node('span',tr(reason)+' '));
   root.append(card);
  }
  if(selection){
   const confirm=node('input');confirm.type='checkbox';confirm.disabled=busy;
   const label=node('label',tr('confirm'));label.append(confirm);
   const submit=button('submit',()=>decide(),true);
   confirm.addEventListener('change',()=>{submit.disabled=!confirm.checked||busy;});
   root.append(node('p',selection.requestId+' · '+tr(selection.nextState)+' · '+tr(selection.reasonCode)),label,submit);
  }
 }
 function choose(record,nextState,reasonCode){if(busy||current()!==identity)return;selection={ownerId:record.ownerId,requestId:record.requestId,eventId:makeId(),priorState:record.reviewState,nextState,reasonCode,confirmation:true};render();}
 async function perform(kind,input,onSuccess){
  if(busy||!identity||current()!==identity)return;
  const before=identity,controller=new AbortController();pending=controller;busy=true;status='loading';render();
  const fresh=()=>pending===controller&&before===current()&&!controller.signal.aborted;
  try{const result=await request(kind,input,controller.signal);if(fresh())onSuccess(result);}
  catch{if(fresh()){status='error';page=null;selection=null;}}
  finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function load(input){selection=null;page=null;filter={...input};return perform('list',input,result=>{page=result;status=result.records.length?'':'empty';});}
 function decide(){if(!selection)return;const input=selection;return perform('review',input,()=>{selection=null;page=null;status='recorded';});}
 function destroy(){destroyed=true;identity=null;reset();}
 sync();return Object.freeze({sync,reset,destroy});
}
