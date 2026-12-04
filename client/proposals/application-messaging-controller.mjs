// Review-only dashboard controller. No automatic send, polling or hosted activation.
// Host must call sync/reset on account lifecycle changes and restrict application
// selection to the authenticated workspace. Server authorization is independent.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const identityOf=s=>id(s?.owner)&&Number.isSafeInteger(s.generation)&&s.generation>=0&&['candidate','employer'].includes(s.role)&&s.verified===true?s.owner+':'+s.generation+':'+s.role:null;
const bodyValid=v=>typeof v==='string'&&v.trim().length>0&&[...v].length<=2000&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(v);
const blank=()=>({status:'idle',applicationId:null,thread:null,latest:true,canSend:false,pending:false});
export function createApplicationMessagingController({enabled=false,client,getSession,render,pageSize=25}={}){
 if([getSession,render,client?.sync,client?.thread,client?.send,client?.pending].some(f=>typeof f!=='function')||!Number.isInteger(pageSize)||pageSize<1||pageSize>50)throw Error('Trusted communication controller required');
 let identity=null,operation=null,state=blank();
 const emit=value=>{state=value;render(structuredClone(value));};
 const current=()=>enabled===true?identityOf(getSession()):null;
 function reset(){operation=null;identity=null;emit(blank());}
 function sync(){
  const next=current();
  const usable=client.sync();
  if(!usable||next===null){if(identity!==null||state.applicationId!==null)reset();return false;}
  if(next!==identity){reset();identity=next;}
  // External receipt changes invalidate a stale composer immediately.
  // After confirmation, require explicit authoritative history refresh.
  if(!operation&&state.applicationId){
   const p=Boolean(client.pending(state.applicationId));
   if(p!==state.pending){
    if(p)emit({...state,pending:true,canSend:false});
    else emit({...blank(),applicationId:state.applicationId,status:'recorded_refresh_required'});
   }
  }
  return true;
 }
 const valid=op=>operation===op&&identity===op.identity&&current()===op.identity;
 function stale(op){if(operation===op&&current()!==op.identity){client.sync();reset();}}
 function begin(){const op={identity};operation=op;return op;}
 const pending=applicationId=>Boolean(client.pending(applicationId));
 function ready(page,latest,status='ready'){
  const p=pending(page.applicationId);
  emit({status,applicationId:page.applicationId,thread:page,latest,pending:p,canSend:latest&&!p});
 }
 function checkPage(page,applicationId,op){
  const s=getSession();
  if(!valid(op)||!page||page.applicationId!==applicationId||page.owner!==s.owner||page.generation!==s.generation||!id(page.participantId)||page.participantId===s.owner||!Array.isArray(page.messages)||page.messages.length>pageSize||typeof page.hasEarlier!=='boolean'||(page.hasEarlier?!page.nextCursor:page.nextCursor!==null))throw Error('Invalid conversation page');
 }
 async function load(applicationId,older=null,latest=true){
  if(!id(applicationId)||!sync()||operation)return false;
  const op=begin(),previous=state.thread;
  // Never retain another application's contents while loading.
  emit({...blank(),status:'loading',applicationId,latest});
  try{
   const page=await client.thread({applicationId,before:older,limit:pageSize});
   if(!valid(op)){stale(op);return false;}
   checkPage(page,applicationId,op);
   if(older!==null&&previous?.participantId!==page.participantId)throw Error('Conversation participant changed');
   ready(page,latest);return true;
  }catch{
   if(valid(op))emit({...blank(),status:'error',applicationId,latest,pending:pending(applicationId)});
   else stale(op);
   return false;
  }finally{if(operation===op)operation=null;}
 }
 async function send(body){
  if(!sync()||operation||state.status!=='ready'||!state.canSend||!state.thread||!bodyValid(body))return false;
  const {applicationId,thread}=state,op=begin();
  emit({...state,status:'sending',canSend:false});
  let recorded=false;
  try{
   const result=await client.send({applicationId,body});
   if(!valid(op)){stale(op);return false;}
   const m=result?.message,s=getSession();
   if(!id(result?.requestId)||!id(m?.id)||m.application_id!==applicationId||m.sender_id!==s.owner||m.body!==body||result.deliveryConfirmed!==false||result.readConfirmed!==false)throw Error('Unconfirmed message');
   recorded=true;
   // Reload from authoritative history rather than synthesizing a delivery receipt.
   const page=await client.thread({applicationId,before:null,limit:pageSize});
   if(!valid(op)){stale(op);return false;}
   checkPage(page,applicationId,op);
   if(page.participantId!==thread.participantId||!page.messages.some(r=>r.id===m.id&&r.sender_id===s.owner&&r.body===body))throw Error('Recorded message not visible in latest page');
   ready(page,true);return true;
  }catch{
   if(valid(op)){
    const p=pending(applicationId);
    emit({...blank(),applicationId,status:recorded?'recorded_refresh_required':p?'outcome_unconfirmed':'error',pending:p});
   }else stale(op);
   return false;
  }finally{if(operation===op)operation=null;}
 }
 async function recover(){
  if(!sync()||operation||!state.applicationId||!pending(state.applicationId)||typeof client.recover!=='function')return false;
  const applicationId=state.applicationId,op=begin();
  emit({...blank(),status:'loading',applicationId,pending:true});
  let recorded=false;
  try{
   const receipt=await client.recover(applicationId);
   if(!valid(op)){stale(op);return false;}
   if(receipt?.applicationId!==applicationId||!id(receipt.requestId)||!['recorded','unconfirmed'].includes(receipt.status)||receipt.deliveryConfirmed!==false||receipt.readConfirmed!==false)throw Error('Receipt unavailable');
   if(receipt.status==='unconfirmed'){
    emit({...blank(),applicationId,status:'outcome_unconfirmed',pending:true});return false;
   }
   if(!id(receipt.messageId)||pending(applicationId))throw Error('Receipt unavailable');
   recorded=true;
   const page=await client.thread({applicationId,before:null,limit:pageSize});
   if(!valid(op)){stale(op);return false;}
   checkPage(page,applicationId,op);
   if(!page.messages.some(m=>m.id===receipt.messageId&&m.sender_id===getSession().owner)){
    emit({...blank(),applicationId,status:'recorded_refresh_required',pending:false});return false;
   }
   ready(page,true);return true;
  }catch{
   if(valid(op))emit({...blank(),applicationId,status:recorded?'recorded_refresh_required':'outcome_unconfirmed',pending:pending(applicationId)});
   else stale(op);
   return false;
  }finally{if(operation===op)operation=null;}
 }
 return Object.freeze({open:applicationId=>load(applicationId),latest:()=>load(state.applicationId),older:()=>state.status==='ready'&&state.thread?.hasEarlier?load(state.applicationId,state.thread.nextCursor,false):false,send,recover,reset,sync});
}
