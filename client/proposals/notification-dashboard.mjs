// Review-only dashboard host. An explicit release gate and trusted session
// provider are required; no auto-registration, timer, hosted change or storage.
// Host must call sync on sign-in/role/locale changes and reset before logout.
import {createNotificationInbox} from './notification-inbox-client.mjs';
import {createNotificationInboxView} from './notification-inbox-view.mjs';
const identity=s=>typeof s?.owner==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
const language=v=>v==='km'?'km':['zh','zh-Hans'].includes(v)?'zh-Hans':'en';
export function createNotificationDashboard({enabled=false,document,candidateRoot,employerRoot,getSession,request,now,onUnreadCount=()=>{},onOpenApplications=null}={}){
 if(!document?.createElement||!candidateRoot?.replaceChildren||!employerRoot?.replaceChildren||candidateRoot===employerRoot||typeof getSession!=='function'||typeof request!=='function')throw Error('Trusted dashboard host required');
 const inbox=createNotificationInbox({enabled,getSession,request,now});
 const roots={candidate:candidateRoot,employer:employerRoot};
 let mounted=null,revision=0;
 const views=Object.fromEntries(Object.entries(roots).map(([role,root])=>[role,createNotificationInboxView({enabled,document,root,getSession,inbox,onOpenApplications:typeof onOpenApplications==='function'?scope=>{
  if(mounted?.role!==role||role!=='candidate'||identity(getSession())!==mounted.key)return false;
  return onOpenApplications(scope);
 }:null,onUnreadCount:total=>{
  const s=getSession();
  if(mounted?.role!==role||identity(s)!==mounted.key)return;
  onUnreadCount(total,{owner:s.owner,generation:s.generation,role});
 }})]));
 function reset(){
  revision++;mounted=null;
  for(const role of Object.keys(roots)){roots[role].hidden=true;views[role].reset();}
 }
 reset();
 async function sync(locale='en'){
  const s=getSession(),key=enabled===true?identity(s):null,lang=language(locale);
  if(!key){reset();return false;}
  if(mounted?.key===key&&mounted.lang===lang)return true;
  reset();
  const rev=revision,role=s.role;
  if(!views[role].mount(lang)||identity(getSession())!==key){reset();return false;}
  mounted={key,lang,role};roots[role].hidden=false;
  await views[role].refresh();
  if(revision!==rev)return false;
  if(identity(getSession())!==key){reset();return false;}
  return true;
 }
 // Event-driven refresh for a verified session (e.g. opening the dashboard).
 // A busy view suppresses overlap; no automatic writes or repeated polling.
 async function refresh(){
  const prior=mounted,rev=revision;
  if(!prior||identity(getSession())!==prior.key){reset();return false;}
  await views[prior.role].refresh();
  if(revision!==rev)return false;
  if(identity(getSession())!==prior.key){reset();return false;}
  return true;
 }
 async function unreadCount(){
  const prior=mounted,rev=revision;
  if(!prior||identity(getSession())!==prior.key)return null;
  let result;
  try{result=await inbox.unreadCount();}
  catch(error){if(revision!==rev||mounted!==prior||identity(getSession())!==prior.key)return null;throw error;}
  if(revision!==rev||mounted!==prior||identity(getSession())!==prior.key)return null;
  if(!Number.isInteger(result?.count)||result.count<0||result.count>100||typeof result.hasMore!=='boolean'||(result.hasMore&&result.count!==100))throw Error('Invalid unread count');
  return result;
 }
 return Object.freeze({sync,refresh,unreadCount,reset});
}
