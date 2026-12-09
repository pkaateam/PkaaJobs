// Review-only application card mount. Host provides a scoped live session.
// No automatic sends or read markers. Closing a card clears visible history.
import {createApplicationMessagingClient} from './application-messaging-client.mjs';
import {createApplicationMessagingController} from './application-messaging-controller.mjs';
import {createApplicationMessagingWorkspace} from './application-messaging-workspace.mjs';
import {createApplicationSafetyClient} from './application-safety-client.mjs';
import {createApplicationSafetyControls} from './application-safety-controls.mjs';
import {createApplicationInboxClient} from './application-inbox-client.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const identity=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&s.verified===true&&['candidate','employer'].includes(s.role)?s.owner+':'+s.generation+':'+s.role:null;
export function mountApplicationCommunication({enabled=false,safetyEnabled=false,recoveryStorage=null,origin,document,root,applicationId,getSession,ensureSession,getLocale=()=> 'en',fetchImpl,allowSend=()=>true,onReadConfirmed=()=>{}}={}){
 if(!root?.replaceChildren||!document?.createElement||!id(applicationId)||[getSession,ensureSession,getLocale,allowSend,onReadConfirmed].some(f=>typeof f!=='function'))throw Error('Trusted application mount required');
 let destroyed=false,visible=false,key=null,state=null;
 let unsubscribeReceipt=null;
 let paintedState=null,paintedLocale=null,paintedWritable=null,ownBlocked=null;
 const chatRoot=safetyEnabled?document.createElement('div'):root,safetyRoot=document.createElement('div');
 const session=()=>destroyed?null:getSession();
 const client=createApplicationMessagingClient({enabled,origin,getSession:session,ensureSession,fetchImpl,recoveryStorage});
 const writable=()=>{try{return allowSend()===true;}catch{return false;}};
 const lang=()=>getLocale()==='km'?'km':['zh','zh-Hans','zh-CN'].includes(getLocale())?'zh':'en';
 const safetyRequest=createApplicationSafetyClient({enabled:enabled&&safetyEnabled,origin,getSession:session,ensureSession,fetchImpl});
 const inbox=createApplicationInboxClient({enabled:enabled&&safetyEnabled,origin,getSession:session,ensureSession,fetchImpl});
 const safetyControls=createApplicationSafetyControls({document,root:safetyRoot,getSession:session,request:safetyRequest,markRead:async thread=>{
   const original=key,prior=state?.thread;
   const receipt=await inbox.markVisibleRead(thread);
   if(visible&&key===original&&identity(session())===original&&state?.thread===prior&&prior===thread){
    // Notify the host only after a verified receipt. A refresh failure must
    // not turn an already recorded read marker into a failed mutation.
    try{await onReadConfirmed({applicationId:thread.applicationId,owner:thread.owner,generation:thread.generation,marked:receipt.marked});}catch{}
   }
   return receipt;
 },onBlockChange:value=>{
   // Read marking, reporting and repeated status checks must not discard an
   // unsent message unless the confirmed permission to compose actually changes.
   const previous=ownBlocked;
   ownBlocked=value;
   if(visible&&key&&identity(session())===key&&state&&(state.canSend&&previous===false)!==(state.canSend&&ownBlocked===false))workspace.render({...state,canSend:writable()&&state.canSend&&ownBlocked===false},lang());
 }});
 const paint=()=>{
  if(visible&&key&&identity(session())===key&&state){
   const locale=lang(),canWrite=writable();
   // A no-op host sync must not replace an active textarea or its unsent draft.
   if(paintedState===state&&paintedLocale===locale&&paintedWritable===canWrite)return;
   if(safetyEnabled){
    if(paintedState!==state){safetyControls.reset();ownBlocked=null;}
    root.replaceChildren(chatRoot,safetyRoot);
    workspace.render({...state,canSend:canWrite&&state.canSend&&ownBlocked===false},locale);
    if(state.status==='ready'&&state.thread)safetyControls.render(state.thread,locale);else safetyControls.reset();
   }else workspace.render({...state,canSend:canWrite&&state.canSend},locale);
   paintedState=state;paintedLocale=locale;paintedWritable=canWrite;
  }else{paintedState=null;paintedLocale=null;paintedWritable=null;ownBlocked=null;safetyControls.reset();workspace.reset();root.replaceChildren();}
 };
 const controller=createApplicationMessagingController({enabled,client,getSession:session,render:value=>{state=value;paint();}});
 const workspace=createApplicationMessagingWorkspace({enabled,document,root:chatRoot,getSession:session,actions:{latest:controller.latest,older:controller.older,send:body=>writable()?controller.send(body):false,...(recoveryStorage!==null?{recover:controller.recover}:{})}});
 async function show(){
  const next=enabled===true?identity(session()):null;
  if(!next){hide();return false;}
  if(next!==key){controller.reset();key=next;}
  visible=true;
  unsubscribeReceipt??=client.subscribe(applicationId,()=>{if(visible&&!destroyed&&key===identity(session()))controller.sync();});
  controller.sync();paint();
  return controller.open(applicationId);
 }
 function hide(){visible=false;unsubscribeReceipt?.();unsubscribeReceipt=null;controller.reset();workspace.reset();safetyControls.reset();root.replaceChildren();}
 function sync(){const next=enabled===true?identity(session()):null;if(next!==key||!next){hide();key=next;client.sync();inbox.sync();return false;}controller.sync();paint();return true;}
 function destroy(){destroyed=true;hide();client.sync();inbox.sync();key=null;}
 return Object.freeze({show,hide,sync,destroy});
}
