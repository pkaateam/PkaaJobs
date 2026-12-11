// Review-only inbox list. Application titles come only from the host's authorized directory.
const labels={
 en:{title:'Conversations',empty:'No conversations on this page.',unread:'Unread',next:'Next page',refresh:'Refresh',unavailable:'Messaging is not released.',working:'Working…',failed:'Unable to complete the action. Please try again.'},
 km:{title:'ការសន្ទនា',empty:'មិនមានការសន្ទនានៅលើទំព័រនេះទេ។',unread:'មិនទាន់អាន',next:'ទំព័របន្ទាប់',refresh:'ផ្ទុកឡើងវិញ',unavailable:'មុខងារផ្ញើសារមិនទាន់បើក។',working:'កំពុងដំណើរការ…',failed:'មិនអាចបញ្ចប់សកម្មភាពបានទេ។ សូមព្យាយាមម្តងទៀត។'},
 zh:{title:'对话',empty:'此页暂无对话。',unread:'未读',next:'下一页',refresh:'刷新',unavailable:'消息功能尚未发布。',working:'处理中…',failed:'无法完成操作，请重试。'}
};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const identity=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
export function createApplicationInboxView({enabled=false,document,root,getSession,open,next,refresh}={}){
 if(!document?.createElement||!root?.replaceChildren||[getSession,open,next,refresh].some(f=>typeof f!=='function'))throw Error('Trusted inbox view required');
 let revision=0;
 function render(page,applications=[],locale='en'){
  const rev=++revision;root.replaceChildren();
  const lang=Object.hasOwn(labels,locale)?locale:'en',t=labels[lang],s=getSession(),key=identity(s);
  const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
  const section=el('section');section.setAttribute('lang',lang==='zh'?'zh-Hans':lang);section.append(el('h2',t.title));
  if(enabled!==true||!key||!page){section.append(el('p',t.unavailable));root.replaceChildren(section);return false;}
  if(page.owner!==s.owner||page.generation!==s.generation||page.role!==s.role||!Array.isArray(page.rows)||page.rows.length>49||typeof page.hasMore!=='boolean'||!Array.isArray(applications))throw Error('Invalid inbox scope');
  const directory=new Map();
  for(const a of applications){
   if(!uuid(a?.id)||typeof a.title!=='string'||!a.title.trim()||a.title.length>300||directory.has(a.id))throw Error('Invalid application directory');
   directory.set(a.id,a.title);
  }
  const status=el('p','');status.setAttribute('role','status');status.setAttribute('aria-atomic','true');section.append(status);
  let busy=false;
  const button=(label,fn)=>{
   const b=el('button',label);b.type='button';
   b.addEventListener('click',async()=>{if(busy||revision!==rev||identity(getSession())!==key)return;busy=true;b.disabled=true;status.textContent=t.working;
    try{await fn();if(revision===rev&&identity(getSession())===key)status.textContent='';}
    catch{if(revision===rev&&identity(getSession())===key)status.textContent=t.failed;}
    finally{if(revision===rev&&identity(getSession())===key){busy=false;b.disabled=false;}}});
   return b;
  };
  const list=el('ul'),seen=new Set();
  for(const row of page.rows){
   if(!uuid(row?.application_id)||seen.has(row.application_id)||!directory.has(row.application_id)||!Number.isSafeInteger(row.unread_count)||row.unread_count<0||typeof row.last_message_at!=='string'||!Number.isFinite(Date.parse(row.last_message_at)))throw Error('Inbox application unavailable');
   seen.add(row.application_id);
   const item=el('li'),time=el('time',row.last_message_at);time.setAttribute('datetime',row.last_message_at);
   item.append(button(directory.get(row.application_id),()=>open(row.application_id)),el('span',t.unread+': '+row.unread_count),time);list.append(item);
  }
  if(!page.rows.length)section.append(el('p',t.empty));
  section.append(list,button(t.refresh,refresh));
  if(page.hasMore)section.append(button(t.next,next));
  root.replaceChildren(section);return true;
 }
 return Object.freeze({render,reset(){revision++;root.replaceChildren();}});
}
