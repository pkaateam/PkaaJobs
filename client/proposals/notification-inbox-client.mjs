// Review-only shared notification inbox. No route registration, hosted activation,
// external notification delivery, local storage or automatic retries.
// request is an injected authenticated REST adapter; server RLS remains mandatory.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v));
const types=['recruitment_status','recruitment_submission','vacancy_review','vacancy_expiry'];
const fields='id,user_id,title,message,type,read_at,created_at';
const active=s=>uuid(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role);
function checkedRow(row,owner){
 if(!uuid(row?.id)||row.user_id!==owner||typeof row.title!=='string'||!row.title.trim()||typeof row.message!=='string'||!(row.type===null||typeof row.type==='string')||!stamp(row.created_at)||!(row.read_at===null||stamp(row.read_at)))throw Error('Invalid notification response');
 return Object.freeze({id:row.id,title:row.title,message:row.message,type:row.type,read_at:row.read_at,created_at:row.created_at});
}
export function createNotificationInbox({enabled=false,getSession,request,now=()=>new Date().toISOString()}={}){
 if([getSession,request,now].some(f=>typeof f!=='function'))throw Error('Trusted dependencies required');
 let identity=null,revision=0,visible=new Map(),busy=false,uncertain=false,preferenceSnapshot=null;
 function sync(){
  const s=getSession(),key=enabled===true&&active(s)?s.owner+':'+s.generation+':'+s.role:null;
  if(key!==identity){identity=key;revision++;visible.clear();busy=false;uncertain=false;preferenceSnapshot=null;}
  return key? s:null;
 }
 function begin(){
  const s=sync();if(!s||busy)throw Error('Notification inbox unavailable or busy');
  busy=true;const key=identity,version=++revision;
  const guard=()=>{const current=sync();if(!current||identity!==key||revision!==version)throw Error('Notification session changed');};
  return {owner:s.owner,guard,finish:()=>{if(identity===key&&revision===version)busy=false;}};
 }
 async function list({category=null,unread=false}={}){
  if(category!==null&&!types.includes(category)||typeof unread!=='boolean')throw Error('Invalid notification filter');
  const op=begin();visible.clear();
  try{
   const q=new URLSearchParams({select:fields,user_id:'eq.'+op.owner,order:'created_at.desc,id.asc',limit:'51'});
   if(category)q.set('type','eq.'+category);if(unread)q.set('read_at','is.null');
   const rows=await request('/rest/v1/notifications?'+q.toString(),'GET');op.guard();
   if(!Array.isArray(rows)||rows.length>51)throw Error('Invalid notification page');
   const items=rows.map(r=>checkedRow(r,op.owner));
   if(new Set(items.map(r=>r.id)).size!==items.length||items.some(r=>category&&r.type!==category||unread&&r.read_at!==null))throw Error('Invalid notification page');
   const page=items.slice(0,50);visible=new Map(page.map(r=>[r.id,r]));uncertain=false;
   return Object.freeze({items:Object.freeze(page),hasMore:items.length>50,visibleUnread:page.filter(r=>r.read_at===null).length});
  }finally{op.finish();}
 }
 async function markRead(id){
  const op=begin();
  try{
   if(uncertain||!uuid(id)||visible.get(id)?.read_at!==null)throw Error('Refresh notification inbox first');
   const readAt=now();if(!stamp(readAt))throw Error('Invalid read time');
   const q=new URLSearchParams({id:'eq.'+id,user_id:'eq.'+op.owner,read_at:'is.null',select:fields});
   // A failed or ambiguous write requires fresh reconciliation rather than automatic retry.
   uncertain=true;
   const rows=await request('/rest/v1/notifications?'+q.toString(),'PATCH',{read_at:readAt},'return=representation');op.guard();
   if(!Array.isArray(rows)||rows.length!==1)throw Error('Read status not confirmed');
   const row=checkedRow(rows[0],op.owner),prior=visible.get(id);
   if(row.id!==id||row.read_at===null||row.title!==prior.title||row.message!==prior.message||row.type!==prior.type||row.created_at!==prior.created_at)throw Error('Read status not confirmed');
   visible.set(id,row);uncertain=false;return row;
  }finally{op.finish();}
 }
 // Account-wide unread count is bounded to a 100+ badge, not an exact total above 100.
 async function unreadCount(){
  const op=begin();
  try{
   const q=new URLSearchParams({select:'id,user_id,read_at',user_id:'eq.'+op.owner,read_at:'is.null',order:'id.asc',limit:'101'});
   const rows=await request('/rest/v1/notifications?'+q.toString(),'GET');op.guard();
   if(!Array.isArray(rows)||rows.length>101||rows.some(r=>!uuid(r?.id)||r.user_id!==op.owner||r.read_at!==null)||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Invalid unread count response');
   return Object.freeze({count:Math.min(rows.length,100),hasMore:rows.length>100});
  }finally{op.finish();}
 }
 // Explicitly mark only the currently loaded unread rows; never mutate unseen records.
 async function markVisibleRead({confirmed=false}={}){
  if(confirmed!==true)throw Error('Explicit confirmation required');
  const op=begin();
  try{
   if(uncertain)throw Error('Refresh notification inbox first');
   const pending=[...visible.values()].filter(r=>r.read_at===null);
   if(!pending.length)return Object.freeze({marked:0});
   if(pending.length>50)throw Error('Invalid notification batch');
   const readAt=now();if(!stamp(readAt))throw Error('Invalid read time');
   const ids=pending.map(r=>r.id);
   const q=new URLSearchParams({id:'in.('+ids.join(',')+')',user_id:'eq.'+op.owner,read_at:'is.null',select:fields});
   uncertain=true;
   const rows=await request('/rest/v1/notifications?'+q.toString(),'PATCH',{read_at:readAt},'return=representation');op.guard();
   if(!Array.isArray(rows)||rows.length!==ids.length)throw Error('Read batch not confirmed');
   const checked=rows.map(r=>checkedRow(r,op.owner));
   if(new Set(checked.map(r=>r.id)).size!==ids.length||checked.some(row=>{
    const prior=visible.get(row.id);
    return !ids.includes(row.id)||!prior||row.read_at===null||row.title!==prior.title||row.message!==prior.message||row.type!==prior.type||row.created_at!==prior.created_at;
   }))throw Error('Read batch not confirmed');
   for(const row of checked)visible.set(row.id,row);
   uncertain=false;return Object.freeze({marked:checked.length});
  }finally{op.finish();}
 }
 // Preserve existing email/push preferences without promising or activating those channels.
 const preferenceKeys=['in_app_enabled','email_enabled','push_enabled'];
 const preferenceFields='user_id,'+preferenceKeys.join(',');
 const checkedPreferences=(row,owner)=>{
  if(row?.user_id!==owner||preferenceKeys.some(key=>typeof row[key]!=='boolean'))throw Error('Invalid notification preferences');
  return Object.freeze(Object.fromEntries(preferenceKeys.map(key=>[key,row[key]])));
 };
 async function loadPreferences(){
  const op=begin();preferenceSnapshot=null;
  try{
   const q=new URLSearchParams({user_id:'eq.'+op.owner,select:preferenceFields,limit:'2'});
   const rows=await request('/rest/v1/notification_preferences?'+q.toString(),'GET');op.guard();
   if(!Array.isArray(rows)||rows.length!==1)throw Error('Preferences not confirmed');
   const values=checkedPreferences(rows[0],op.owner);
   preferenceSnapshot=values;return values;
  }finally{op.finish();}
 }
 // Compare-and-set the loaded state. A conflict or ambiguous response invalidates
 // the snapshot and requires an explicit reload rather than another write.
 async function savePreferences({confirmed=false,values}={}){
  if(confirmed!==true||!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).length!==3||preferenceKeys.some(key=>!Object.hasOwn(values,key)||typeof values[key]!=='boolean'))throw Error('Explicit confirmed preferences required');
  const desired=Object.fromEntries(preferenceKeys.map(key=>[key,values[key]]));
  const op=begin();
  try{
   const prior=preferenceSnapshot;
   if(!prior)throw Error('Load saved preferences first');
   if(preferenceKeys.every(key=>prior[key]===desired[key]))return prior;
   preferenceSnapshot=null;
   const q=new URLSearchParams({user_id:'eq.'+op.owner,select:preferenceFields});
   for(const key of preferenceKeys)q.set(key,'eq.'+prior[key]);
   const rows=await request('/rest/v1/notification_preferences?'+q.toString(),'PATCH',desired,'return=representation');op.guard();
   if(!Array.isArray(rows)||rows.length!==1)throw Error('Preferences not confirmed');
   const saved=checkedPreferences(rows[0],op.owner);
   if(preferenceKeys.some(key=>saved[key]!==desired[key]))throw Error('Preferences not confirmed');
   preferenceSnapshot=saved;return saved;
  }finally{op.finish();}
 }
 function clear(){revision++;visible.clear();busy=false;uncertain=true;identity=null;preferenceSnapshot=null;}
 return Object.freeze({list,markRead,unreadCount,markVisibleRead,loadPreferences,savePreferences,clear});
}
