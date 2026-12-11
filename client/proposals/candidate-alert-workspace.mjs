// CAN-R07-C03 review-only candidate workspace. No timers, storage, dispatch or auto-import.
import {createCandidateCloudAlerts} from './candidate-alert-cloud-client.mjs';
const keys=['keyword','industry','location','experience','frequency','paused'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const identity=s=>typeof s?.owner==='string'&&uuid.test(s.owner)&&s.verified===true&&s.role==='candidate'&&Number.isSafeInteger(s.generation)&&s.generation>=0?s.owner+':'+s.generation:null;
const labels={
 en:['Cloud job alert preferences','Preferences only. No email, push or Telegram delivery. Device alerts are separate.','Load / refresh alerts','Job keywords','Industry','Location','Experience','Frequency','Paused','Create paused alert','Review edit','Pause','Resume','Delete','Confirm change','Cancel','Refresh required before changing alerts.','No saved cloud alerts.','Request failed or not confirmed. Refresh before retrying.','Change confirmed. Refresh to continue.','Loading…','Instant','Daily','Weekly','Active','All jobs','Alerts loaded. Review your preferences below.','Saved alerts','Create a paused alert to get started. Review and confirm before saving.','You have reached the 30-alert limit. Delete an existing alert before creating another.','Any','Status','Use at most 120 characters, without control characters.','Use at most 100 characters, without control characters.','Select a listed frequency.','Alert summary','Remaining capacity'],
 km:['ចំណូលចិត្តការជូនដំណឹងការងារលើពពក','សម្រាប់ចំណូលចិត្តប៉ុណ្ណោះ។ មិនផ្ញើអ៊ីមែល Push ឬ Telegram ទេ។ ការជូនដំណឹងលើឧបករណ៍ដាច់ដោយឡែក។','ផ្ទុក / ធ្វើបច្ចុប្បន្នភាព','ពាក្យគន្លឹះការងារ','វិស័យ','ទីតាំង','បទពិសោធន៍','ប្រេកង់','ផ្អាក','បង្កើតការជូនដំណឹងដែលផ្អាក','ពិនិត្យការកែប្រែ','ផ្អាក','បន្ត','លុប','បញ្ជាក់ការផ្លាស់ប្តូរ','បោះបង់','សូមធ្វើបច្ចុប្បន្នភាពមុនកែប្រែ។','មិនមានការជូនដំណឹងលើពពក។','សំណើបរាជ័យ ឬមិនបានបញ្ជាក់។ សូមធ្វើបច្ចុប្បន្នភាព។','បានបញ្ជាក់។ សូមធ្វើបច្ចុប្បន្នភាពដើម្បីបន្ត។','កំពុងផ្ទុក…','ភ្លាមៗ','ប្រចាំថ្ងៃ','ប្រចាំសប្តាហ៍','សកម្ម','ការងារទាំងអស់','បានផ្ទុកការជូនដំណឹង។ សូមពិនិត្យចំណូលចិត្តខាងក្រោម។','ការជូនដំណឹងដែលបានរក្សាទុក','បង្កើតការជូនដំណឹងដែលផ្អាក ដើម្បីចាប់ផ្តើម។ សូមពិនិត្យ និងបញ្ជាក់មុនរក្សាទុក។','អ្នកបានឈានដល់ដែនកំណត់ ៣០។ សូមលុបការជូនដំណឹងមួយ មុនបង្កើតថ្មី។','ទាំងអស់','ស្ថានភាព','ប្រើតួអក្សរមិនលើស ១២០ ដោយគ្មានតួអក្សរបញ្ជា។','ប្រើតួអក្សរមិនលើស ១០០ ដោយគ្មានតួអក្សរបញ្ជា។','សូមជ្រើសរើសប្រេកង់ក្នុងបញ្ជី។','សេចក្តីសង្ខេបការជូនដំណឹង','ចំនួនដែលអាចបង្កើតបន្ថែម'],
 'zh-Hans':['云端职位提醒偏好','仅保存偏好，不发送邮件、推送或 Telegram。设备提醒独立保存。','加载 / 刷新提醒','职位关键词','行业','地点','经验','频率','已暂停','创建暂停的提醒','审核编辑','暂停','恢复','删除','确认变更','取消','修改前请刷新提醒。','没有云端提醒。','请求失败或未确认。请刷新后重试。','变更已确认，请刷新后继续。','加载中…','即时','每日','每周','启用','全部职位','提醒已加载。请查看下方偏好设置。','已保存提醒','创建一个暂停的提醒以开始。保存前请审核并确认。','已达到 30 条提醒上限。请先删除现有提醒再创建。','不限','状态','最多输入 120 个字符，不得包含控制字符。','最多输入 100 个字符，不得包含控制字符。','请选择列表中的频率。','提醒概览','剩余容量']
};
const language=v=>v==='km'?'km':['zh','zh-Hans'].includes(v)?'zh-Hans':'en';
export function createCandidateAlertWorkspace({enabled=false,document,root,getSession,request,newId}={}){
 if(!document?.createElement||!root?.replaceChildren||typeof getSession!=='function')throw Error('Trusted alert workspace required');
 const client=createCandidateCloudAlerts({enabled,getSession,request,newId});
 let key=null,lang='en',version=0,renderVersion=0,busy=false,loaded=false,rows=[],pending=null,message=16;
 const valid=()=>enabled===true&&key!==null&&identity(getSession())===key;
 const make=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 function reset(){version++;renderVersion++;key=null;busy=false;loaded=false;rows=[];pending=null;message=16;client.clear();root.replaceChildren();root.hidden=true;}
 function sync(locale='en'){
  const next=enabled===true?identity(getSession()):null,languageCode=language(locale);
  if(!next){reset();return false;}
  if(key===next&&lang===languageCode)return true;
  // Changing locale also discards drafts and in-flight results. No implicit requests.
  reset();key=next;lang=languageCode;root.hidden=false;render();return true;
 }
 function render(){
  if(!valid()){reset();return;}
  const rv=++renderVersion,scope=version,t=labels[lang],panel=make('section');
  panel.setAttribute('lang',lang);panel.append(make('h2',t[0]),make('p',t[1]));
  const current=()=>valid()&&version===scope&&renderVersion===rv;
  const button=(text,action,disabled=false)=>{
   const n=make('button',text);n.type='button';n.className='btn btn-outline';n.disabled=disabled;
   n.addEventListener('click',()=>{if(!current()||n.disabled||busy)return false;return action();});return n;
  };
  const status=make('p',t[message]);status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  panel.append(button(t[2],refresh,busy),status);
  if(loaded&&!busy){
   const form=(row=null)=>{
    const section=make('div'),inputs={};
    for(const [i,k] of keys.slice(0,5).entries()){
     const label=make('label',t[i+3]),input=make(k==='frequency'?'select':'input');
     if(k==='frequency'){for(const [j,value] of ['instant','daily','weekly'].entries()){const option=make('option',t[21+j]);option.value=value;input.append(option);}input.value=row?.frequency??'daily';}
     else{input.type='text';input.maxLength=k==='keyword'?120:100;input.value=row?.[k]??'';}
     label.append(input);section.append(label);inputs[k]=input;
    }
    const feedback=make('p','');feedback.setAttribute('role','alert');feedback.setAttribute('aria-atomic','true');section.append(feedback);
    section.append(button(row?t[10]:t[9],()=>{
     const values={},errors=[];
     for(const [i,k] of keys.slice(0,5).entries()){
      const raw=inputs[k].value,value=typeof raw==='string'?raw.trim():null;
      const invalid=value===null||(k==='frequency'?!['instant','daily','weekly'].includes(value):[...value].length>(k==='keyword'?120:100)||/[\u0000-\u001f\u007f-\u009f]/u.test(value));
      inputs[k].setAttribute('aria-invalid',invalid?'true':'false');
      if(invalid)errors.push(t[i+3]+': '+t[k==='frequency'?34:k==='keyword'?32:33]);
      else values[k]=value;
     }
     feedback.textContent=errors.join(' ');
     if(errors.length)return false;
     values.paused=row?.paused??true;
     pending={action:row?'update':'create',id:row?.id,values};render();
    },pending!==null||(!row&&rows.length>=30)));return section;
   };
   const summary=make('section');summary.setAttribute('aria-label',t[35]);summary.append(make('h3',t[35]));
   const pausedCount=rows.filter(row=>row.paused).length;
   summary.append(make('p',t[27]+': '+rows.length+' / 30'),make('p',t[24]+': '+(rows.length-pausedCount)),make('p',t[8]+': '+pausedCount),make('p',t[36]+': '+(30-rows.length)));
   panel.append(summary);
   if(!rows.length)panel.append(make('p',t[28]));
   if(rows.length>=30)panel.append(make('p',t[29]));
   panel.append(form());
   for(const row of rows){
    const card=make('article');card.className='pj-alert-card';
    card.append(make('h3',row.keyword||row.industry||row.location||t[25]),make('p',[row.industry,row.location,row.experience,t[21+['instant','daily','weekly'].indexOf(row.frequency)],row.paused?t[8]:t[24]].filter(Boolean).join(' · ')),form(row));
    const values=Object.fromEntries(keys.map(k=>[k,row[k]]));values.paused=!row.paused;
    card.append(button(row.paused?t[12]:t[11],()=>{pending={action:'update',id:row.id,values};render();},pending!==null),button(t[13],()=>{pending={action:'delete',id:row.id};render();},pending!==null));panel.append(card);
   }
   if(pending){
    // Render an explicit review of the exact frozen payload before any write.
    const review=make('section');review.append(make('h3',t[14]));
    const row=rows.find(r=>r.id===pending.id),data=pending.values??row;
    const actionLabel=pending.action==='delete'?t[13]:pending.action==='create'?t[9]:row&&data.paused!==row.paused?(data.paused?t[11]:t[12]):t[10];
    review.append(make('p',actionLabel));
    if(data){
     const details=make('dl');
     for(const [label,value] of [[t[3],data.keyword],[t[4],data.industry],[t[5],data.location],[t[6],data.experience],[t[7],t[21+['instant','daily','weekly'].indexOf(data.frequency)]],[t[31],data.paused?t[8]:t[24]]])details.append(make('dt',label),make('dd',value||t[30]));
     review.append(details);
    }
    review.append(button(t[14],commit),button(t[15],()=>{pending=null;render();}));panel.append(review);
   }
  }
  root.replaceChildren(panel);
 }
 async function refresh(){
  if(!valid()||busy)return false;
  const v=version;busy=true;loaded=false;rows=[];pending=null;message=20;render();
  try{const result=await client.list();if(v!==version)return false;if(!valid()){reset();return false;}rows=result;loaded=true;message=rows.length?26:17;return true;}
  catch{if(v===version&&valid())message=18;return false;}
  finally{if(v===version){if(!valid())reset();else{busy=false;render();}}}
 }
 async function commit(){
  if(!valid()||busy||!loaded||!pending)return false;
  const v=version,op=pending;pending=null;busy=true;loaded=false;rows=[];message=20;render();
  try{
   if(op.action==='create')await client.create(op.values);
   else if(op.action==='update')await client.update(op.id,op.values,true);
   else await client.remove(op.id,true);
   if(v!==version)return false;if(!valid()){reset();return false;}message=19;return true;
  }catch{if(v===version&&valid())message=18;return false;}
  finally{if(v===version){if(!valid())reset();else{busy=false;render();}}}
 }
 reset();return Object.freeze({sync,reset});
}
