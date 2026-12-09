// Explicitly mounted, inactive-by-default user privacy center. No automatic deletion.
import {createUserPrivacyClient} from './user-privacy-client.mjs';
const labels={
 title:['Privacy Center','មជ្ឈមណ្ឌលឯកជនភាព','隐私中心'],note:['Requests are for review only. No account is deleted automatically.','សំណើសម្រាប់ពិនិត្យប៉ុណ្ណោះ។ គណនីមិនត្រូវបានលុបដោយស្វ័យប្រវត្តិទេ។','请求仅供审核，不会自动删除账户。'],
 export:['Download selected profile fields (JSON)','ទាញយកទិន្នន័យប្រវត្តិរូបដែលបានជ្រើសរើស (JSON)','下载选定的个人资料字段（JSON）'],private:['Keep the downloaded file private. This is not a complete account export.','រក្សាឯកសារដែលបានទាញយកជាឯកជន។ នេះមិនមែនជាទិន្នន័យគណនីទាំងអស់ទេ។','请妥善保管下载文件。这不是完整账户数据导出。'],
 type:['Request type','ប្រភេទសំណើ','请求类型'],'data-access-review':['Data access review','ពិនិត្យការចូលប្រើទិន្នន័យ','数据访问审核'],'data-correction-review':['Data correction review','ពិនិត្យការកែទិន្នន័យ','数据更正审核'],'account-erasure-review':['Account erasure review','ពិនិត្យសំណើលុបគណនី','账户删除审核'],
 confirm:['I confirm this review request.','ខ្ញុំបញ្ជាក់សំណើពិនិត្យនេះ។','我确认此审核请求。'],submit:['Submit review request','ដាក់សំណើពិនិត្យ','提交审核请求'],retry:['Retry same request','សាកល្បងសំណើដដែលម្តងទៀត','重试同一请求'],
 requestId:['Request ID — save this for tracking','លេខសម្គាល់សំណើ — រក្សាទុកសម្រាប់តាមដាន','请求 ID — 请保存以便查询'],lookup:['Check status','ពិនិត្យស្ថានភាព','查询状态'],pending_review:['Pending review','រង់ចាំពិនិត្យ','待审核'],under_review:['Under review','កំពុងពិនិត្យ','审核中'],closed:['Closed','បានបិទ','已关闭'],loading:['Working…','កំពុងដំណើរការ…','处理中…'],error:['Operation not confirmed. Try again.','មិនបានបញ្ជាក់ប្រតិបត្តិការ។ សូមសាកល្បងម្តងទៀត។','操作未确认，请重试。'],exported:['Profile file prepared.','បានរៀបចំឯកសារប្រវត្តិរូប។','个人资料文件已准备。'],invalid:['Enter a valid request ID.','បញ្ចូលលេខសម្គាល់សំណើត្រឹមត្រូវ។','请输入有效的请求 ID。']
};
const types=['data-access-review','data-correction-review','account-erasure-review'];
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function startUserPrivacy({enabled=false,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,saveFile,makeId=()=>globalThis.crypto.randomUUID()}={}){
 if(enabled!==true)return Object.freeze({sync:()=>false,reset:()=>{},destroy:()=>{}});
 if(!root||typeof document?.createElement!=='function'||typeof saveFile!=='function'||typeof makeId!=='function')throw Error('Privacy center dependencies required');
 const request=createUserPrivacyClient({enabled:true,origin,getSession,ensureSession,fetchImpl});
 let destroyed=false,identity=null,pending=null,busy=false,type=types[0],lookup='',draft=null,receipt=null,message='';
 const current=()=>{const s=getSession();return !destroyed&&uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verifiedAccount===true?s.owner+':'+s.generation:null;};
 const tr=k=>labels[k]?.[getLocale()==='km'?1:['zh','zh-Hans','zh-CN'].includes(getLocale())?2:0]??k;
 const node=(tag,value)=>{const el=document.createElement(tag);if(value!==undefined)el.textContent=value;return el;};
 const button=(key,fn,disabled)=>{const b=node('button',tr(key));b.type='button';b.disabled=Boolean(disabled);b.addEventListener('click',fn);return b;};
 function reset(){pending?.abort();pending=null;busy=false;type=types[0];lookup='';draft=null;receipt=null;message='';render();}
 function sync(){const next=current();if(next!==identity||!next){identity=next;reset();}else render();return Boolean(next);}
 function render(){
  root.replaceChildren();if(!identity||identity!==current())return;
  root.append(node('h3',tr('title')),node('p',tr('note')),node('p',tr('private')));
  root.append(button('export',()=>perform('export',undefined,result=>{saveFile('pkaajobs-profile.json',JSON.stringify(result,null,2));message='exported';}),busy));
  const choice=node('select');for(const value of types){const option=node('option',tr(value));option.value=value;choice.append(option);}choice.value=type;choice.disabled=busy||Boolean(draft);
  const choiceLabel=node('label',tr('type')+' ');choiceLabel.append(choice);root.append(choiceLabel);
  choice.addEventListener('change',()=>{if(!busy&&!draft&&types.includes(choice.value)){type=choice.value;render();}});
  const confirm=node('input');confirm.type='checkbox';confirm.disabled=busy;
  const confirmLabel=node('label',tr('confirm')+' ');confirmLabel.append(confirm);
  const submit=button(draft?'retry':'submit',()=>{
   if(!confirm.checked||busy||current()!==identity)return;
   if(!draft){const requestId=makeId();if(!uuid(requestId)){message='error';render();return;}draft={requestId,type,confirmation:true};}
   lookup=draft.requestId;const input=draft;
   void perform('submit',input,result=>{receipt=result;lookup=result.requestId;draft=null;message='';});
  },true);
  confirm.addEventListener('change',()=>{submit.disabled=!confirm.checked||busy;});root.append(confirmLabel,submit);
  const tracking=node('input');tracking.value=lookup;tracking.maxLength=36;tracking.autocomplete='off';tracking.disabled=busy;
  const trackingLabel=node('label',tr('requestId')+' ');trackingLabel.append(tracking);
  tracking.addEventListener('input',()=>{lookup=tracking.value;});
  root.append(trackingLabel,button('lookup',()=>{const requestId=lookup.trim();if(!uuid(requestId)){message='invalid';render();return;}void perform('status',{requestId},result=>{receipt=result;message='';});},busy));
  if(receipt){root.append(node('p',receipt.requestId+' · '+tr(receipt.type)+' · '+tr(receipt.reviewState)));}
  const status=node('p',message?tr(message):'');status.setAttribute('role','status');root.append(status);
 }
 async function perform(kind,input,onSuccess){
  if(busy||!identity||identity!==current())return;
  const before=identity,controller=new AbortController();pending=controller;busy=true;message='loading';if(kind!=='export')receipt=null;render();
  const fresh=()=>pending===controller&&before===current()&&!controller.signal.aborted;
  try{const result=await request(kind,input,controller.signal);if(fresh())onSuccess(result);}
  catch{if(fresh())message='error';}
  finally{if(fresh()){pending=null;busy=false;render();}}
 }
 function destroy(){destroyed=true;identity=null;reset();}
 sync();return Object.freeze({sync,reset,destroy});
}
