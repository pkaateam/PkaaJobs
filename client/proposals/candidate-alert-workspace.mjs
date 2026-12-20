// CAN-R07-C03 review-only candidate workspace. No timers, storage, dispatch or auto-import.
import {createCandidateCloudAlerts,duplicateAlertPreference} from './candidate-alert-cloud-client.mjs';
const keys=['keyword','industry','location','experience','frequency','paused'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const identity=s=>typeof s?.owner==='string'&&uuid.test(s.owner)&&s.verified===true&&s.role==='candidate'&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;
const labels={
 en:['Cloud job alert preferences','Preferences only. No email, push or Telegram delivery. Device alerts are separate.','Load / refresh alerts','Job keywords','Industry','Location','Experience','Frequency','Paused','Create paused alert','Review edit','Pause','Resume','Delete','Confirm change','Cancel','Refresh required before changing alerts.','No saved cloud alerts.','Request failed or not confirmed. Refresh before retrying.','Change confirmed. Refresh to continue.','Loading…','Instant','Daily','Weekly','Active','All jobs','Alerts loaded. Review your preferences below.','Saved alerts','Create a paused alert to get started. Review and confirm before saving.','You have reached the 30-alert limit. Delete an existing alert before creating another.','Any','Status','Use at most 120 characters, without control characters.','Use at most 100 characters, without control characters.','Select a listed frequency.','Alert summary','Remaining capacity','Filter alerts','All alerts','Active only','Paused only','Showing alerts','No alerts match this filter.'],
 km:['ចំណូលចិត្តការជូនដំណឹងការងារលើពពក','សម្រាប់ចំណូលចិត្តប៉ុណ្ណោះ។ មិនផ្ញើអ៊ីមែល Push ឬ Telegram ទេ។ ការជូនដំណឹងលើឧបករណ៍ដាច់ដោយឡែក។','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','ពាក្យគន្លឹះការងារ','វិស័យ','ទីតាំង','បទពិសោធន៍','ប្រេកង់','ផ្អាក','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','ផ្អាក','បន្ត','លុប','បញ្ជាក់ការផ្លាស់ប្តូរ','បោះបង់','សូមធ្វើបច្ចុប្បន្នភាពមុនកែប្រែ។','មិនមានការជូនដំណឹងលើពពក។','សំណើបរាជ័យ ឬមិនបានបញ្ជាក់។ សូមធ្វើបច្ចុប្បន្នភាព។','បានបញ្ជាក់។ សូមធ្វើបច្ចុប្បន្នភាពដើម្បីបន្ត។','កំពុងផ្ទុក…','ភ្លាមៗ','ប្រចាំថ្ងៃ','ប្រចាំសប្តាហ៍','សកម្ម','ការងារទាំងអស់','បានផ្ទុកការជូនដំណឹង។ សូមពិនិត្យចំណូលចិត្តខាងក្រោម។','ការជូនដំណឹងដែលបានរក្សាទុក','បង្កើតការជូនដំណឹងដែលផ្អាក ដើម្បីចាប់ផ្តើម។ សូមពិនិត្យ និងបញ្ជាក់មុនរក្សាទុក។','អ្នកបានឈានដល់ដែនកំណត់ ៣០។ សូមលុបការជូនដំណឹងមួយ មុនបង្កើតថ្មី។','ទាំងអស់','ស្ថានភាព','ប្រើតួអក្សរមិនលើស ១២០ ដោយគ្មានតួអក្សរបញ្ជា។','ប្រើតួអក្សរមិនលើស ១០០ ដោយគ្មានតួអក្សរបញ្ជា។','សូមជ្រើសរើសប្រេកង់ក្នុងបញ្ជី។','សេចក្តីសង្ខេបការជូនដំណឹង','ចំនួនដែលអាចបង្កើតបន្ថែម','ត្រងការជូនដំណឹង','ការជូនដំណឹងទាំងអស់','សកម្មប៉ុណ្ណោះ','ផ្អាកប៉ុណ្ណោះ','ការជូនដំណឹងដែលបង្ហាញ','មិនមានការជូនដំណឹងត្រូវនឹងតម្រងនេះទេ។'],
 'zh-Hans':['云端职位提醒偏好','仅保存偏好，不发送邮件、推送或 Telegram。设备提醒独立保存。','加载 / 刷新提醒','职位关键词','行业','地点','经验','频率','已暂停','创建暂停的提醒','审核编辑','暂停','恢复','删除','确认变更','取消','修改前请刷新提醒。','没有云端提醒。','请求失败或未确认。请刷新后重试。','变更已确认，请刷新后继续。','加载中…','即时','每日','每周','启用','全部职位','提醒已加载。请查看下方偏好设置。','已保存提醒','创建一个暂停的提醒以开始。保存前请审核并确认。','已达到 30 条提醒上限。请先删除现有提醒再创建。','不限','状态','最多输入 120 个字符，不得包含控制字符。','最多输入 100 个字符，不得包含控制字符。','请选择列表中的频率。','提醒概览','剩余容量','筛选提醒','全部提醒','仅启用','仅暂停','显示提醒','没有符合此筛选条件的提醒。']
};
const reviewLabels={
 en:['Changes to saved alert','Current','Proposed','No preferences changed.'],
 km:['ការផ្លាស់ប្តូរការជូនដំណឹងដែលបានរក្សាទុក','បច្ចុប្បន្ន','ស្នើថ្មី','មិនមានការផ្លាស់ប្តូរចំណូលចិត្តទេ។'],
 'zh-Hans':['已保存提醒的变更','当前','拟修改为','偏好没有变更。']
};
const preferenceNotices={
 en:{duplicate:'An alert with these preferences already exists. Edit that alert instead.',resume:'Resuming an alert changes its saved preference only. It does not grant notification consent or authorize delivery.'},
 km:{duplicate:'មានការជូនដំណឹងដែលមានចំណូលចិត្តដូចគ្នារួចហើយ។ សូមកែប្រែការជូនដំណឹងនោះ។',resume:'ការបន្តការជូនដំណឹងគ្រាន់តែផ្លាស់ប្តូរចំណូលចិត្តដែលបានរក្សាទុកប៉ុណ្ណោះ។ វាមិនផ្តល់ការយល់ព្រម ឬអនុញ្ញាតឱ្យផ្ញើការជូនដំណឹងទេ។'},
 'zh-Hans':{duplicate:'具有相同偏好的提醒已存在，请编辑该提醒。',resume:'恢复提醒仅更改已保存的偏好，不代表同意接收通知，也不授权发送。'}
};
const language=v=>v==='km'?'km':['zh','zh-Hans'].includes(v)?'zh-Hans':'en';
let workspaceSequence=0;
export function createCandidateAlertWorkspace({enabled=false,document,root,getSession,request,newId}={}){
 if(!document?.createElement||!root?.replaceChildren||typeof getSession!=='function')throw Error('Trusted alert workspace required');
 const client=createCandidateCloudAlerts({enabled,getSession,request,newId});
 const workspaceId=++workspaceSequence;
 let key=null,lang='en',version=0,renderVersion=0,busy=false,loaded=false,rows=[],pending=null,message=16,filter='all';
 const valid=()=>enabled===true&&key!==null&&identity(getSession())===key;
 const ownsFocus=()=>root.contains?.(document.activeElement)===true;
 const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 function reset(){version++;renderVersion++;key=null;busy=false;loaded=false;rows=[];pending=null;message=16;filter='all';client.clear();root.replaceChildren();root.hidden=true;}
 function sync(locale='en'){
  const next=enabled===true?identity(getSession()):null,languageCode=language(locale);
  if(!next){reset();return false;}
  if(key===next&&lang===languageCode)return true;
  // Changing locale also discards drafts and in-flight results. No implicit requests.
  reset();key=next;lang=languageCode;root.hidden=false;render();return true;
 }
 function render(focusTarget=null,restoredDraft=null){
  if(!valid()){reset();return;}
  const rv=++renderVersion,scope=version,t=labels[lang],panel=make('section');
  panel.setAttribute('lang',lang);panel.append(make('h2',t[0]),make('p',t[1]));
  const current=()=>{
   // Fail closed on interaction even before the host delivers its session-reset event.
   if(!valid()){reset();return false;}
   return version===scope&&renderVersion===rv;
  };
  const focusTargets=new Map();
  const remember=(name,node)=>{focusTargets.set(name,node);return node;};
  const button=(text,action,disabled=false)=>{
   const n=make('button',text);n.type='button';n.className='btn btn-outline';n.disabled=disabled;
   n.addEventListener('click',()=>{if(!current()||n.disabled||busy)return false;return action();});return n;
  };
  const status=make('p',t[message]);status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.setAttribute('aria-atomic','true');status.setAttribute('tabindex','-1');
  panel.append(remember('refresh',button(t[2],refresh,busy)),remember('operation-status',status));
  if(loaded&&!busy){
   let formSequence=0;
   const form=(row=null)=>{
    const section=make('div'),inputs={},fieldErrors={},messages=new Map(),origin=row?row.id+':edit':'create';
    const formId='pj-alert-validation-'+workspaceId+'-'+rv+'-'+(++formSequence);
    // Named form landmarks distinguish repeated preference fields without changing submission behavior.
    const formName=row?t[10]+' '+(formSequence-1)+': '+(row.keyword||row.industry||row.location||t[25]):t[9];
    section.setAttribute('role','form');section.setAttribute('aria-label',formName);
    const draft=restoredDraft?.origin===origin?restoredDraft.values:null;
    for(const [i,k] of keys.slice(0,5).entries()){
     const label=make('label',t[i+3]),input=make(k==='frequency'?'select':'input');
     if(k==='frequency'){for(const [j,value] of ['instant','daily','weekly'].entries()){const option=make('option',t[21+j]);option.value=value;input.append(option);}input.value=draft?.frequency??row?.frequency??'daily';}
     else{input.type='text';input.maxLength=k==='keyword'?120:100;input.value=draft?.[k]??row?.[k]??'';}
     // While a review is pending, only its exact reviewed payload can be acted on.
     input.disabled=pending!==null;
     const error=make('p','');error.setAttribute('id',formId+'-'+k);error.hidden=true;
     label.append(input);section.append(label,error);inputs[k]=input;fieldErrors[k]=error;
    }
    const feedback=make('p','');feedback.setAttribute('role','alert');feedback.setAttribute('aria-atomic','true');section.append(feedback);
    const valueOf=k=>{
     const raw=inputs[k].value;return typeof raw==='string'?raw.trim():null;
    };
    const invalidValue=(k,value)=>value===null||(k==='frequency'?!['instant','daily','weekly'].includes(value):[...value].length>(k==='keyword'?120:100)||/[\u0000-\u001f\u007f-\u009f]/u.test(value));
    const updateSummary=()=>{feedback.textContent=keys.slice(0,5).filter(k=>messages.has(k)).map(k=>messages.get(k)).join(' ');};
    const markField=(k,i,invalid)=>{
     const input=inputs[k],error=fieldErrors[k];
     input.setAttribute('aria-invalid',invalid?'true':'false');
     if(invalid){
      const message=t[k==='frequency'?34:k==='keyword'?32:33];
      error.textContent=message;error.hidden=false;
      input.setAttribute('aria-describedby',formId+'-'+k);
      messages.set(k,t[i+3]+': '+message);
     }else{
      error.textContent='';error.hidden=true;messages.delete(k);
      if(typeof input.removeAttribute==='function')input.removeAttribute('aria-describedby');
      else input.setAttribute('aria-describedby','');
     }
    };
    for(const [i,k] of keys.slice(0,5).entries()){
     const correct=()=>{
      if(!current()||pending||busy||!messages.has(k)||invalidValue(k,valueOf(k)))return;
      markField(k,i,false);updateSummary();
     };
     inputs[k].addEventListener('input',correct);
     inputs[k].addEventListener('change',correct);
    }
    section.append(remember(origin,button(row?t[10]:t[9],()=>{
     const values={};let firstInvalid=null;
     for(const [i,k] of keys.slice(0,5).entries()){
      const value=valueOf(k),invalid=invalidValue(k,value);
      markField(k,i,invalid);
      if(invalid)firstInvalid??=inputs[k];else values[k]=value;
     }
     updateSummary();
     if(firstInvalid){firstInvalid?.focus?.();return false;}
     values.paused=row?.paused??true;
     if(rows.some(existing=>existing.id!==row?.id&&duplicateAlertPreference(existing,values))){
      feedback.textContent=preferenceNotices[lang].duplicate;inputs.keyword.focus?.();return false;
     }
     pending={action:row?'update':'create',id:row?.id,values,origin};render('review');
    },pending!==null||(!row&&rows.length>=30))));return section;
   };
   const summary=make('section');summary.setAttribute('aria-label',t[35]);summary.append(make('h3',t[35]));
   const pausedCount=rows.filter(row=>row.paused).length;
   summary.append(make('p',t[27]+': '+rows.length+' / 30'),make('p',t[24]+': '+(rows.length-pausedCount)),make('p',t[8]+': '+pausedCount),make('p',t[36]+': '+(30-rows.length)));
   panel.append(summary);
   if(!rows.length)panel.append(make('p',t[28]));
   if(rows.length>=30)panel.append(make('p',t[29]));
   panel.append(form());
   const group=make('div');group.setAttribute('role','group');group.setAttribute('aria-label',t[37]);
   const filteredCount=make('p','');filteredCount.setAttribute('role','status');filteredCount.setAttribute('aria-atomic','true');
   const noMatches=make('p',t[42]);
   const cards=[],filters=[];
   const applyFilter=()=>{
    let count=0;
    for(const {row,card} of cards){const show=filter==='all'||(filter==='paused'?row.paused:!row.paused);card.hidden=!show;if(show)count++;}
    for(const {mode,control} of filters)control.setAttribute('aria-pressed',String(mode===filter));
    filteredCount.textContent=t[41]+': '+count+' / '+rows.length;
    noMatches.hidden=count!==0||rows.length===0;
   };
   for(const [mode,label] of [['all',t[38]],['active',t[39]],['paused',t[40]]]){
    const control=button(label,()=>{if(pending)return false;filter=mode;applyFilter();return true;},pending!==null);
    filters.push({mode,control});group.append(control);
   }
   panel.append(group,filteredCount,noMatches);
   for(const row of rows){
    const card=make('article');card.className='pj-alert-card';
    card.append(make('h3',row.keyword||row.industry||row.location||t[25]),make('p',[row.industry,row.location,row.experience,t[21+['instant','daily','weekly'].indexOf(row.frequency)],row.paused?t[8]:t[24]].filter(Boolean).join(' · ')),form(row));
    const values=Object.fromEntries(keys.map(k=>[k,row[k]]));values.paused=!row.paused;
    const toggle=row.id+':toggle',remove=row.id+':delete';
    card.append(remember(toggle,button(row.paused?t[12]:t[11],()=>{pending={action:'update',id:row.id,values,origin:toggle};render('review');},pending!==null)),remember(remove,button(t[13],()=>{pending={action:'delete',id:row.id,origin:remove};render('review');},pending!==null)));cards.push({row,card});panel.append(card);
   }
   applyFilter();
   if(pending){
    // Render an explicit review of the exact frozen payload before any write.
    const review=make('section'),heading=make('h3',t[14]);heading.setAttribute('tabindex','-1');review.append(remember('review',heading));
    const row=rows.find(r=>r.id===pending.id),data=pending.values??row;
    const actionLabel=pending.action==='delete'?t[13]:pending.action==='create'?t[9]:row&&data.paused!==row.paused?(data.paused?t[11]:t[12]):t[10];
    review.append(make('p',actionLabel));
    if(pending.action==='update'&&row?.paused===true&&data?.paused===false)review.append(make('p',preferenceNotices[lang].resume));
    if(data){
     const details=make('dl');
     for(const [label,value] of [[t[3],data.keyword],[t[4],data.industry],[t[5],data.location],[t[6],data.experience],[t[7],t[21+['instant','daily','weekly'].indexOf(data.frequency)]],[t[31],data.paused?t[8]:t[24]]])details.append(make('dt',label),make('dd',value||t[30]));
     review.append(details);
    }
    if(pending.action==='update'&&row&&pending.values){
     const words=reviewLabels[lang],changes=make('section');
     changes.setAttribute('aria-label',words[0]);changes.append(make('h4',words[0]));
     const display=(k,value)=>k==='paused'?(value?t[8]:t[24]):k==='frequency'?t[21+['instant','daily','weekly'].indexOf(value)]:(value||t[30]);
     const changed=keys.filter(k=>row[k]!==pending.values[k]);
     if(!changed.length)changes.append(make('p',words[3]));
     else{
      const list=make('ul');
      for(const k of changed){
       const item=make('li'),name=k==='paused'?t[31]:t[3+keys.indexOf(k)];
       item.append(make('strong',name),make('p',words[1]+': '+display(k,row[k])),make('p',words[2]+': '+display(k,pending.values[k])));
       list.append(item);
      }
      changes.append(list);
     }
     review.append(changes);
    }
    review.append(button(t[14],commit),button(t[15],()=>{const origin=pending.origin,draft=origin==='create'||origin?.endsWith(':edit')?{origin,values:pending.values}:null;pending=null;render(origin,draft);}));panel.append(review);
   }
  }
  root.replaceChildren(panel);
  if(focusTarget&&current())focusTargets.get(focusTarget)?.focus?.();
 }
 async function refresh(){
  if(!valid()||busy)return false;
  const v=version;busy=true;loaded=false;rows=[];pending=null;message=20;render(ownsFocus()?'operation-status':null);
  try{const result=await client.list();if(v!==version)return false;if(!valid()){reset();return false;}rows=result;loaded=true;message=rows.length?26:17;return true;}
  catch{if(v===version&&valid())message=18;return false;}
  finally{if(v===version){if(!valid())reset();else{const recover=ownsFocus();busy=false;render(recover?'refresh':null);}}}
 }
 async function commit(){
  if(!valid()||busy||!loaded||!pending)return false;
  const v=version,op=pending;pending=null;busy=true;loaded=false;rows=[];message=20;render(ownsFocus()?'operation-status':null);
  try{
   if(op.action==='create')await client.create(op.values);
   else if(op.action==='update')await client.update(op.id,op.values,true);
   else await client.remove(op.id,true);
   if(v!==version)return false;if(!valid()){reset();return false;}message=19;return true;
  }catch{if(v===version&&valid())message=18;return false;}
  finally{if(v===version){if(!valid())reset();else{const recover=ownsFocus();busy=false;render(recover?'refresh':null);}}}
 }
 reset();return Object.freeze({sync,reset});
}
