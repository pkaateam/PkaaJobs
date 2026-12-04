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
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const identity=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
export function createNotificationInboxView({enabled=false,document,root,getSession,inbox}={}){
 if(!document?.createElement||!root?.replaceChildren||typeof getSession!=='function'||['list','markRead','clear'].some(k=>typeof inbox?.[k]!=='function'))throw Error('Trusted notification view required');
 let revision=0;
 function reset(){revision++;inbox.clear();root.replaceChildren();}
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
  const lock=value=>{busy=value;refresh.disabled=value;category.disabled=value;unread.disabled=value;};
  const current=()=>{if(same())return true;if(revision===rev)reset();return false;};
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
     }catch{if(!current())return;badge.textContent=a.unknown;}
    }
    const list=el('ul'),seen=new Set();
    for(const row of page.items){
     if(!uuid(row?.id)||seen.has(row.id)||typeof row.title!=='string'||typeof row.message!=='string'||!Number.isFinite(Date.parse(row.created_at))||!(row.read_at===null||Number.isFinite(Date.parse(row.read_at))))throw Error('Invalid notification');
     seen.add(row.id);
     const item=el('li'),heading=el('strong',row.title),message=el('p',row.message),time=el('time',new Date(row.created_at).toLocaleString(lang==='zh'?'zh-Hans':lang));
     time.setAttribute('datetime',row.created_at);item.append(heading,message,time,el('p',row.read_at===null?t.new:t.seen));
     if(row.read_at===null){
      const read=el('button',t.read);read.type='button';
      read.addEventListener('click',async()=>{
       if(!current()||busy||!read.isConnected||read.disabled)return;
       lock(true);read.disabled=true;
       try{await inbox.markRead(row.id);if(!current())return;lock(false);await load();}
       catch{if(current()){results.replaceChildren();badge.textContent='';status.textContent=t.unconfirmed;}}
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
      }catch{if(current()){results.replaceChildren();badge.textContent='';status.textContent=t.unconfirmed;}}
      finally{if(current())lock(false);}
     });
    }
    results.replaceChildren(actions,list);
    status.textContent=page.items.length?t.count+': '+page.visibleUnread+(page.hasMore?' · '+t.more:''):t.empty;
   }catch{if(current()){results.replaceChildren();status.textContent=t.error;}}
   finally{if(current())lock(false);}
  }
  refresh.addEventListener('click',load);category.addEventListener('change',load);unread.addEventListener('change',load);
  section.append(categoryLabel,unreadLabel,refresh);if(advanced)section.append(badge);section.append(status,results);root.replaceChildren(section);
  return true;
 }
 return Object.freeze({mount,reset});
}
