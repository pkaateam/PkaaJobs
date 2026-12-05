// Review-only inbox dashboard; metadata is fetched by the scoped inbox client.
// The host supplies an authorized title directory for precisely the returned IDs.
// No polling, automatic reads, local storage, or cross-account data retention.
import {createApplicationInboxClient} from './application-inbox-client.mjs';
import {createApplicationInboxView} from './application-inbox-view.mjs';
import {mountApplicationCommunication} from './application-communication-mount.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const identity=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
const words={en:['Load conversations','Loading…','Inbox unavailable. Refresh to retry.','Unread on this page','Close conversation'],km:['ផ្ទុកការសន្ទនា','កំពុងផ្ទុក…','មិនអាចផ្ទុកការសន្ទនា។ សូមព្យាយាមម្តងទៀត។','មិនទាន់អាននៅទំព័រនេះ','បិទការសន្ទនា'],zh:['加载对话','正在加载…','收件箱暂不可用，请刷新重试。','本页未读','关闭对话']};
export function mountApplicationInboxDashboard({enabled=false,recoveryStorage=null,origin,document,root,getSession,ensureSession,getLocale=()=> 'en',loadDirectory,fetchImpl}={}){
 if(!root?.replaceChildren||!document?.createElement||[getSession,ensureSession,getLocale,loadDirectory].some(f=>typeof f!=='function'))throw Error('Trusted inbox host required');
 let destroyed=false,active=false,key=null,op=null,page=null,directory=[],mount=null,selected=null,revision=0,paintRevision=0,error=false,pageBefore=null;
 let paintedLocale=null;
 const session=()=>active&&!destroyed?getSession():null;
 const client=createApplicationInboxClient({enabled,origin,getSession:session,ensureSession,fetchImpl});
 const lang=()=>getLocale()==='km'?'km':['zh','zh-Hans','zh-CN'].includes(getLocale())?'zh':'en';
 const listRoot=document.createElement('div'),threadRoot=document.createElement('div');
 function close(){mount?.destroy();mount=null;selected=null;threadRoot.replaceChildren();}
 function clear(){revision++;paintRevision++;op?.abort();op=null;page=null;pageBefore=null;directory=[];error=false;close();view.reset();root.replaceChildren();}
 function reset(){active=false;key=null;paintedLocale=null;clear();client.sync();}
 function sync(){
  const next=enabled===true&&!destroyed?identity(getSession()):null;
  if(!next){reset();return false;}
  if(key!==next){reset();key=next;active=true;client.sync();}
  // Unchanged host sync must not detach the focused conversation or inbox controls.
  if(paintedLocale!==lang())paint();
  mount?.sync();return true;
 }
 function paint(){
  if(!active||identity(session())!==key)return;
  paintedLocale=lang();
  const t=words[paintedLocale],rev=++paintRevision,el=(tag,value)=>{const n=document.createElement(tag);if(value!==undefined)n.textContent=value;return n;};
  const button=(label,fn)=>{const b=el('button',label);b.type='button';b.disabled=Boolean(op);b.addEventListener('click',()=>{if(rev===paintRevision&&identity(session())===key&&!b.disabled)void fn();});return b;};
  const bar=el('div'),status=el('p',op?t[1]:error?t[2]:page?t[3]+': '+page.rows.reduce((sum,r)=>sum+BigInt(r.unread_count),0n).toString():'');status.setAttribute('role','status');
  bar.append(button(t[0],refresh),status);if(selected)bar.append(button(t[4],async()=>{close();paint();await refresh();}));
  root.replaceChildren(bar,listRoot,threadRoot);
  if(page)view.render(page,directory,lang());else view.reset();
 }
 async function load(before=null,preserve=false){
  if(!sync()||op)return false;
  const current=key,controller=new AbortController(),rev=++revision,previousStatus=directory.find(r=>r.id===selected)?.status;op=controller;page=null;directory=[];error=false;if(!preserve)close();paint();
  const valid=()=>op===controller&&revision===rev&&identity(session())===current&&!controller.signal.aborted;
  try{
   const result=await client.list({before,limit:25});if(!valid())return false;
   const ids=result.rows.map(r=>r.application_id),records=await loadDirectory({owner:result.owner,generation:result.generation,role:result.role,ids,signal:controller.signal});
   if(!valid())return false;
   if(!Array.isArray(records)||records.length!==ids.length||new Set(records.map(r=>r?.id)).size!==ids.length||records.some(r=>!ids.includes(r.id)||typeof r.title!=='string'||!r.title.trim()||r.title.length>300))throw Error('Directory mismatch');
   page=result;pageBefore=before;directory=records.map(r=>({id:r.id,title:r.title,status:r.status}));if(selected&&(!ids.includes(selected)||previousStatus!==directory.find(r=>r.id===selected)?.status))close();return true;
  }catch{if(valid()){page=null;directory=[];error=true;close();}return false;}
  finally{if(valid()){op=null;paint();}else if(op===controller)reset();}
 }
 async function open(applicationId){
  if(!active||op||identity(session())!==key||!page?.rows.some(r=>r.application_id===applicationId)||!directory.some(r=>r.id===applicationId))return false;
  close();selected=applicationId;mount=mountApplicationCommunication({enabled:true,safetyEnabled:true,recoveryStorage,origin,document,root:threadRoot,applicationId,getSession:session,ensureSession,getLocale,fetchImpl,allowSend:()=>['submitted','reviewing','shortlisted','interview'].includes(directory.find(r=>r.id===applicationId)?.status),onReadConfirmed:async receipt=>{
   if(mount!==instance||identity(session())!==key||receipt.applicationId!==selected||receipt.owner!==session()?.owner||receipt.generation!==session()?.generation)return;
   // Refresh authoritative metadata, not an optimistic decrement. Preserve
   // the selected conversation and draft if it is still on this page.
   await load(pageBefore,true);
  }});paint();
  const instance=mount;const result=await instance.show();return mount===instance&&identity(session())===key&&result;
 }
 const refresh=()=>load(null),next=()=>page?.nextCursor?load(page.nextCursor):false;
 const view=createApplicationInboxView({enabled,document,root:listRoot,getSession:session,open,next,refresh});
 return Object.freeze({sync,refresh,reset,destroy(){destroyed=true;reset();}});
}
