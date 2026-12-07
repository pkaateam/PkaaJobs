import {localizeNotification} from './notification-localization.mjs';
// Review-only DOM view; host must call reset on logout/role changes.
// No innerHTML, persistent storage, hosted activation or external delivery.
const labels={
 en:{title:'Notifications',all:'All categories',status:'Application status',submission:'Applications',vacancy:'Vacancy review',expiry:'Vacancy expiration',unread:'Unread only',refresh:'Refresh',read:'Mark as read',seen:'Read',new:'Unread',count:'Unread on this page',more:'Showing the latest 50 matching notifications.',empty:'No notifications.',loading:'Loading notifications…',error:'Notifications unavailable. Refresh to retry.',unconfirmed:'Read status not confirmed. Refresh to check.',disabled:'Notification center unavailable.',category:'Category'},
 km:{title:'ការជូនដំណឹង',all:'គ្រប់ប្រភេទ',status:'ស្ថានភាពពាក្យសុំ',submission:'ពាក្យសុំការងារ',vacancy:'ការពិនិត្យការងារ',expiry:'ការងារផុតកំណត់',unread:'មិនទាន់អានប៉ុណ្ណោះ',refresh:'ផ្ទុកឡើងវិញ',read:'សម្គាល់ថាបានអាន',seen:'បានអាន',new:'មិនទាន់អាន',count:'មិនទាន់អាននៅទំព័រនេះ',more:'បង្ហាញការជូនដំណឹងថ្មីបំផុត ៥០ ដែលត្រូវនឹងតម្រង។',empty:'មិនមានការជូនដំណឹងទេ។',loading:'កំពុងផ្ទុកការជូនដំណឹង…',error:'មិនអាចផ្ទុកការជូនដំណឹង។ សូមផ្ទុកឡើងវិញ។',unconfirmed:'មិនទាន់បញ្ជាក់ស្ថានភាពអាន។ សូមផ្ទុកឡើងវិញ។',disabled:'មជ្ឈមណ្ឌលជូនដំណឹងមិនទាន់អាចប្រើបាន។',category:'ប្រភេទ'},
 zh:{title:'通知',all:'所有类别',status:'申请状态',submission:'职位申请',vacancy:'职位审核',expiry:'职位到期',unread:'仅未读',refresh:'刷新',read:'标为已读',seen:'已读',new:'未读',count:'本页未读',more:'显示最近50条匹配的通知。',empty:'没有通知。',loading:'正在加载通知…',error:'通知暂不可用，请刷新重试。',unconfirmed:'阅读状态未确认，请刷新查看。',disabled:'通知中心暂不可用。',category:'类别'}
};
const advancedLabels={
 en:{account:'Unread in account',unknown:'Account unread count unavailable',bulk:'Mark visible notifications as read',confirm:'Confirm marking visible notifications as read',cancel:'Cancel'},
 km:{account:'មិនទាន់អានក្នុងគណនី',unknown:'មិនអាចរាប់ការជូនដំណឹងមិនទាន់អានក្នុងគណនី',bulk:'សម្គាល់ការជូនដំណឹងដែលបង្ហាញថាបានអាន',confirm:'បញ្ជាក់ការសម្គាល់ថាបានអាន',cancel:'បោះបង់'},
 zh:{account:'账户未读',unknown:'无法获取账户未读数量',bulk:'将当前显示的通知标为已读',confirm:'确认将当前显示的通知标为已读',cancel:'取消'}
};
const preferenceLabels={
 en:{title:'Notification preferences',in_app_enabled:'In-app notifications',email_enabled:'Email preference',push_enabled:'Push preference',note:'Saving preferences does not activate email or push delivery.',load:'Load preferences',save:'Review preference changes',confirm:'Confirm preference changes',cancel:'Cancel changes',saved:'Preferences saved.',loaded:'Preferences loaded.',error:'Preferences not confirmed. Load again before saving.'},
 km:{title:'ចំណូលចិត្តការជូនដំណឹង',in_app_enabled:'ការជូនដំណឹងក្នុងកម្មវិធី',email_enabled:'ចំណូលចិត្តអ៊ីមែល',push_enabled:'ចំណូលចិត្តការជូនដំណឹងលើឧបករណ៍',note:'ការរក្សាទុកចំណូលចិត្តមិនបើកសេវាផ្ញើអ៊ីមែល ឬការជូនដំណឹងលើឧបករណ៍ទេ។',load:'ផ្ទុកចំណូលចិត្ត',save:'ពិនិត្យការផ្លាស់ប្តូរ',confirm:'បញ្ជាក់ការផ្លាស់ប្តូរ',cancel:'បោះបង់ការផ្លាស់ប្តូរ',saved:'បានរក្សាទុកចំណូលចិត្ត។',loaded:'បានផ្ទុកចំណូលចិត្ត។',error:'មិនទាន់បញ្ជាក់ចំណូលចិត្ត។ សូមផ្ទុកម្តងទៀត។'},
 zh:{title:'通知偏好',in_app_enabled:'应用内通知',email_enabled:'电子邮件偏好',push_enabled:'推送偏好',note:'保存偏好不会启用电子邮件或推送服务。',load:'加载偏好',save:'检查偏好更改',confirm:'确认偏好更改',cancel:'取消更改',saved:'偏好已保存。',loaded:'偏好已加载。',error:'偏好未确认，请重新加载后再保存。'}
};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const identity=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
export function createNotificationInboxView({enabled=false,document,root,getSession,inbox,onUnreadCount=()=>{},onOpenApplications=null}={}){
 if(!document?.createElement||!root?.replaceChildren||typeof getSession!=='function'||['list','markRead','clear'].some(k=>typeof inbox?.[k]!=='function'))throw Error('Trusted notification view required');
 let revision=0,refreshCurrent=null;
 function reset(){revision++;refreshCurrent=null;inbox.clear();root.replaceChildren();}
 function mount(locale='en'){
  reset();
  const rev=revision,key=identity(getSession()),lang=locale==='zh-Hans'?'zh':Object.hasOwn(labels,locale)?locale:'en',t=labels[lang];
  const advanced=typeof inbox.unreadCount==='function'&&typeof inbox.markVisibleRead==='function',a=advancedLabels[lang];
  const same=()=>revision===rev&&key!==null&&identity(getSession())===key;
  const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  const section=el('section');section.setAttribute('lang',lang==='zh'?'zh-Hans':lang);section.append(el('h2',t.title));
  if(enabled!==true||!key){section.append(el('p',t.disabled));root.replaceChildren(section);return false;}
  const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const category=el('select'),categoryLabel=el('label',t.category+' ');
  for(const [value,text] of [['',t.all],['recruitment_status',t.status],['recruitment_submission',t.submission],['vacancy_review',t.vacancy],['vacancy_expiry',t.expiry]]){const opt=el('option',text);opt.value=value;category.append(opt);}
  categoryLabel.append(category);
  const unread=el('input');unread.type='checkbox';const unreadLabel=el('label');unreadLabel.append(unread,el('span',t.unread));
  const refresh=el('button',t.refresh);refresh.type='button';const results=el('div'),badge=el('p');let busy=false;
  badge.setAttribute('aria-live','polite');
  let syncPreferences=()=>{};
  const lock=value=>{busy=value;refresh.disabled=value;category.disabled=value;unread.disabled=value;syncPreferences();};
  const current=()=>{if(same())return true;if(revision===rev)reset();return false;};
  const publishCount=total=>{if(same()){try{onUnreadCount(total);}catch{}}};
  async function load(){
   if(!current()||busy)return;
   lock(true);results.replaceChildren();status.textContent=t.loading;badge.textContent='';
   try{
    const page=await inbox.list({category:category.value||null,unread:unread.checked===true});
    if(!current())return;
    if(!Array.isArray(page?.items)||page.items.length>50||typeof page.hasMore!=='boolean'||page.visibleUnread!==page.items.filter(r=>r.read_at===null).length)throw Error('Invalid page');
    if(advanced){
     try{
      const total=await inbox.unreadCount();
      if(!current())return;
      if(!Number.isInteger(total?.count)||total.count<0||total.count>100||typeof total.hasMore!=='boolean'||(total.hasMore&&total.count!==100))throw Error('Invalid count');
      badge.textContent=a.account+': '+total.count+(total.hasMore?'+':'');
      publishCount(total);
     }catch{if(!current())return;badge.textContent=a.unknown;publishCount(null);}
    }
    const list=el('ul'),seen=new Set();
    for(const row of page.items){
     if(!uuid(row?.id)||seen.has(row.id)||typeof row.title!=='string'||typeof row.message!=='string'||!Number.isFinite(Date.parse(row.created_at))||!(row.read_at===null||Number.isFinite(Date.parse(row.read_at))))throw Error('Invalid notification');
     seen.add(row.id);
     const display=localizeNotification(row,lang);
     const item=el('li'),heading=el('strong',display.title),message=el('p',display.message),time=el('time',new Date(row.created_at).toLocaleString(lang==='zh'?'zh-Hans':lang));
     time.setAttribute('datetime',row.created_at);item.append(heading,message,time,el('p',row.read_at===null?t.new:t.seen));
     if(typeof onOpenApplications==='function'&&getSession()?.role==='candidate'&&['recruitment_status','recruitment_submission'].includes(row.type)){
      const open=el('button',({en:'View my applications',km:'មើលពាក្យសុំរបស់ខ្ញុំ',zh:'查看我的申请'})[lang]);open.type='button';
      open.addEventListener('click',()=>{if(!current()||busy||!open.isConnected||open.disabled)return;const session=getSession();if(session?.role==='candidate')void onOpenApplications({owner:session.owner,generation:session.generation,role:session.role});});
      item.append(open);
     }
     if(row.read_at===null){
      const read=el('button',t.read);read.type='button';
      read.addEventListener('click',async()=>{
       if(!current()||busy||!read.isConnected||read.disabled)return;
       lock(true);read.disabled=true;
       try{await inbox.markRead(row.id);if(!current())return;lock(false);await load();}
       catch{if(current()){results.replaceChildren();badge.textContent='';status.textContent=t.unconfirmed;publishCount(null);}}
       finally{if(current())lock(false);}
      });item.append(read);
     }
     list.append(item);
    }
    const actions=el('div');
    if(advanced&&page.visibleUnread>0){
     const bulk=el('button',a.bulk),confirm=el('button',a.confirm),cancel=el('button',a.cancel);
     for(const b of [bulk,confirm,cancel])b.type='button';
     const idle=()=>{actions.replaceChildren(bulk);};
     idle();
     bulk.addEventListener('click',()=>{if(current()&&!busy&&bulk.isConnected)actions.replaceChildren(confirm,cancel);});
     cancel.addEventListener('click',()=>{if(current()&&!busy&&cancel.isConnected)idle();});
     confirm.addEventListener('click',async()=>{
      if(!current()||busy||!confirm.isConnected)return;
      lock(true);confirm.disabled=true;cancel.disabled=true;
      try{
       const changed=await inbox.markVisibleRead({confirmed:true});
       if(!current())return;
       if(changed?.marked!==page.visibleUnread)throw Error('Read batch not confirmed');
       lock(false);await load();
      }catch{if(current()){results.replaceChildren();badge.textContent='';status.textContent=t.unconfirmed;publishCount(null);}}
      finally{if(current())lock(false);}
     });
    }
    results.replaceChildren(actions,list);
    status.textContent=page.items.length?t.count+': '+page.visibleUnread+(page.hasMore?' · '+t.more:''):t.empty;
   }catch{if(current()){results.replaceChildren();status.textContent=t.error;publishCount(null);}}
   finally{if(current())lock(false);}
  }
  let preferencesPanel=null;
  if(typeof inbox.loadPreferences==='function'&&typeof inbox.savePreferences==='function'){
   const p=preferenceLabels[lang],keys=['in_app_enabled','email_enabled','push_enabled'];
   preferencesPanel=el('section');preferencesPanel.append(el('h3',p.title),el('p',p.note));
   const prefStatus=el('p');prefStatus.setAttribute('role','status');prefStatus.setAttribute('aria-live','polite');
   const inputs=Object.fromEntries(keys.map(k=>{const input=el('input');input.type='checkbox';const label=el('label');label.append(input,el('span',p[k]));preferencesPanel.append(label);return [k,input];}));
   const fetchPrefs=el('button',p.load),review=el('button',p.save),confirm=el('button',p.confirm),cancel=el('button',p.cancel),actions=el('div');
   for(const b of [fetchPrefs,review,confirm,cancel])b.type='button';
   let snapshot=null,pending=null;
   const valid=v=>v&&keys.every(k=>typeof v[k]==='boolean');
   const apply=v=>{if(!valid(v))throw Error('Invalid preferences');snapshot=Object.fromEntries(keys.map(k=>[k,v[k]]));for(const k of keys)inputs[k].checked=snapshot[k];};
   const idle=()=>{pending=null;actions.replaceChildren(review);syncPreferences();};
   syncPreferences=()=>{fetchPrefs.disabled=busy;review.disabled=busy||!snapshot;confirm.disabled=busy||!pending;cancel.disabled=busy||!pending;for(const k of keys)inputs[k].disabled=busy||!snapshot||!!pending;};
   function invalidate(){snapshot=null;for(const k of keys)inputs[k].checked=false;idle();prefStatus.textContent=p.error;}
   fetchPrefs.addEventListener('click',async()=>{
    if(!current()||busy||!fetchPrefs.isConnected)return;
    snapshot=null;for(const k of keys)inputs[k].checked=false;idle();lock(true);prefStatus.textContent=t.loading;
    try{const values=await inbox.loadPreferences();if(!current())return;apply(values);prefStatus.textContent=p.loaded;}
    catch{if(current())invalidate();}
    finally{if(current())lock(false);}
   });
   review.addEventListener('click',()=>{
    if(!current()||busy||!snapshot||!review.isConnected)return;
    pending=Object.freeze(Object.fromEntries(keys.map(k=>[k,inputs[k].checked===true])));
    actions.replaceChildren(confirm,cancel);syncPreferences();
   });
   cancel.addEventListener('click',()=>{if(current()&&!busy&&snapshot&&cancel.isConnected){apply(snapshot);idle();}});
   confirm.addEventListener('click',async()=>{
    if(!current()||busy||!pending||!confirm.isConnected)return;
    const values=pending;lock(true);
    try{const saved=await inbox.savePreferences({confirmed:true,values});if(!current())return;if(!valid(saved)||keys.some(k=>saved[k]!==values[k]))throw Error('Preferences not confirmed');apply(saved);idle();prefStatus.textContent=p.saved;}
    catch{if(current())invalidate();}
    finally{if(current())lock(false);}
   });
   preferencesPanel.append(fetchPrefs,actions,prefStatus);idle();
  }
  refreshCurrent=load;
  refresh.addEventListener('click',load);category.addEventListener('change',load);unread.addEventListener('change',load);
  section.append(categoryLabel,unreadLabel,refresh);if(advanced)section.append(badge);section.append(status,results);if(preferencesPanel)section.append(preferencesPanel);root.replaceChildren(section);
  return true;
 }
 return Object.freeze({mount,reset,refresh:()=>refreshCurrent?refreshCurrent():Promise.resolve(false)});
}
