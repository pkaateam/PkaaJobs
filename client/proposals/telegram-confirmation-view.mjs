// REVIEW ONLY. No live route, credentials or account mutation.
import {createTelegramTrustedApprovalClient} from './telegram-trusted-approval-client.mjs';
import {createTelegramPreparationClient} from './telegram-confirmation-preparation-client.mjs';
import {createTelegramConfirmationRecovery} from './telegram-confirmation-recovery.mjs';
import {createTelegramConfirmationReceiptClient,createTelegramPreparationReceiptClient} from './telegram-confirmation-receipt-client.mjs';
// Host transport must obtain independently verified approval. Clicking is not
// proof of identity. Persistent uncertainty reconciliation is a release gate.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const clock=v=>Number.isSafeInteger(v)&&v>=0;
const labels={
 title:['Telegram account confirmation','ការបញ្ជាក់គណនី Telegram','Telegram 账户确认'],
 note:['Review the exact operation. Confirmation alone does not change your account.','ពិនិត្យប្រតិបត្តិការឱ្យបានត្រឹមត្រូវ។ ការបញ្ជាក់មិនផ្លាស់ប្តូរគណនីដោយផ្ទាល់ទេ។','请核对具体操作。仅确认不会更改账户。'],
 link:['Link Telegram account','ភ្ជាប់គណនី Telegram','绑定 Telegram 账户'],
 unlink:['Unlink Telegram account','ផ្តាច់គណនី Telegram','解绑 Telegram 账户'],
 preferences:['Change notification preferences','ផ្លាស់ប្តូរការកំណត់ការជូនដំណឹង','更改通知偏好'],
 enabled:['Notifications on','បើកការជូនដំណឹង','开启通知'],
 disabled:['Notifications off','បិទការជូនដំណឹង','关闭通知'],
 telegramId:['Telegram user ID','លេខសម្គាល់អ្នកប្រើ Telegram','Telegram 用户 ID'],
 language:['Notification language','ភាសាជូនដំណឹង','通知语言'],
 approve:['Confirm this exact operation','បញ្ជាក់ប្រតិបត្តិការនេះ','确认此具体操作'],
 cancel:['Cancel','បោះបង់','取消'],
 expired:['Confirmation expired. Review the operation again.','ការបញ្ជាក់ផុតកំណត់។ សូមពិនិត្យប្រតិបត្តិការឡើងវិញ។','确认已过期，请重新审核操作。'],
 pending:['Checking confirmation…','កំពុងពិនិត្យការបញ្ជាក់…','正在核对确认…'],
 denied:['Confirmation unavailable. No account change is confirmed.','មិនអាចបញ្ជាក់បាន។ មិនមានការបញ្ជាក់ថាគណនីបានផ្លាស់ប្តូរទេ។','无法确认。尚未确认任何账户更改。'],
 uncertain:['Outcome unconfirmed. Do not resubmit.','លទ្ធផលមិនទាន់បញ្ជាក់។ កុំផ្ញើឡើងវិញ។','结果未确认，请勿重复提交。'],
 preparationReceipt:['Check historical preparation receipt','ពិនិត្យបង្កាន់ដៃរៀបចំប្រវត្តិ','查询历史准备回执'],
 preparationRecorded:['Historical preparation recorded. Recovery remains blocked; do not resubmit.','បានកត់ត្រាការរៀបចំប្រវត្តិ។ ការស្ដារនៅតែត្រូវបានរារាំង។ កុំផ្ញើឡើងវិញ។','已记录历史准备操作。恢复仍被阻止，请勿重复提交。'],
 preparationAbsent:['No preparation receipt observed. Do not resubmit.','មិនឃើញបង្កាន់ដៃរៀបចំ។ កុំផ្ញើឡើងវិញ។','未查到准备回执，请勿重复提交。'],
 receipt:['Check historical confirmation receipt','ពិនិត្យបង្កាន់ដៃបញ្ជាក់ប្រវត្តិ','查询历史确认回执'],
 recorded:['Historical confirmation recorded. Account change and retry are not authorized by this receipt.','មានកំណត់ត្រាបញ្ជាក់ប្រវត្តិ។ បង្កាន់ដៃនេះមិនអនុញ្ញាតឱ្យផ្លាស់ប្តូរគណនី ឬផ្ញើឡើងវិញទេ។','已记录历史确认。此回执不授权更改账户或重试。'],
 absent:['No confirmation receipt observed. Do not resubmit.','មិនឃើញបង្កាន់ដៃបញ្ជាក់។ កុំផ្ញើឡើងវិញ។','未查到确认回执，请勿重复提交。'],
 receiptUnavailable:['Historical receipt unavailable. Recovery remains blocked.','មិនអាចពិនិត្យបង្កាន់ដៃប្រវត្តិ។ ការស្ដារឡើងវិញនៅតែត្រូវបានរារាំង។','历史回执不可用，恢复仍被阻止。'],
 confirmed:['Confirmation recorded. Account change not yet performed.','បានកត់ត្រាការបញ្ជាក់។ មិនទាន់ផ្លាស់ប្តូរគណនីទេ។','确认已记录，尚未执行账户更改。']
};
function operation(input){
 if(!input||typeof input!=='object'||Array.isArray(input))return null;
 const k=input.operation,keys=['operation',...(k==='link'?['initData']:k==='preferences'?['enabled','locale']:[])];
 if(!['link','unlink','preferences'].includes(k)||Reflect.ownKeys(input).length!==keys.length||keys.some(x=>!Object.hasOwn(input,x)))return null;
 if(k==='link'&&(typeof input.initData!=='string'||!input.initData||input.initData.length>8192))return null;
 if(k==='preferences'&&(typeof input.enabled!=='boolean'||!['en','km','zh'].includes(input.locale)))return null;
 return Object.freeze({...input});
}
function detailsMatch(d,v){
 if(!d||typeof d!=='object'||Array.isArray(d)||d.operation!==v.operation)return false;
 const keys=Reflect.ownKeys(d);
 if(v.operation==='link')return keys.length===2&&Object.hasOwn(d,'telegramUserId')&&typeof d.telegramUserId==='string'&&/^[1-9][0-9]{0,15}$/.test(d.telegramUserId)&&BigInt(d.telegramUserId)<=9007199254740991n;
 if(v.operation==='preferences')return keys.length===3&&Object.hasOwn(d,'enabled')&&Object.hasOwn(d,'locale')&&d.enabled===v.enabled&&d.locale===v.locale;
 return keys.length===1;
}
export function createTelegramConfirmationView({enabled=false,document,root,getSession,getLocale=()=> 'en',prepare,approve,now=Date.now,getStorage,getLocks,makeId,allowReceipt=false,allowPreparationReceipt=false,requireAttemptBinding=false,prepareAttempt,origin,ensureSession,fetchImpl}={}){
 if(enabled!==true||!root||typeof document?.createElement!=='function'||![getSession,getLocale,requireAttemptBinding===true?prepareAttempt:prepare,approve,now].every(f=>typeof f==='function'))return Object.freeze({review:async()=>false,sync:()=>false,destroy:()=>{}});
 let dead=false,identity=null,frame=0,pending=null,challenge=null,notice='',last=0,receiptResult=null;
 const blocked=new Set();
 const recovery=createTelegramConfirmationRecovery({getStorage,getLocks,makeId});
 const receiptClient=createTelegramConfirmationReceiptClient({enabled:allowReceipt===true,origin,getSession,ensureSession,fetchImpl});
 const preparationClient=createTelegramPreparationReceiptClient({enabled:allowPreparationReceipt===true,origin,getSession,ensureSession,fetchImpl});
 const recoveryClient=ref=>ref?.phase==='prepare'&&allowPreparationReceipt===true?preparationClient:ref?.phase==='confirm'&&allowReceipt===true?receiptClient:null;
 const readRef=()=>{try{return identity?recovery.read(identity.owner):null;}catch{return null;}};
 const sameRef=(a,b)=>Boolean(a&&b&&a.attemptId===b.attemptId&&a.phase===b.phase&&a.challengeId===b.challengeId);
 function isBlocked(){if(!identity)return true;if(blocked.has(identity.owner))return true;try{return recovery.read(identity.owner)!==null;}catch{return true;}}
 const current=()=>{const s=getSession();return !dead&&s?.verified===true&&uuid(s.owner)&&(requireAttemptBinding!==true||uuid(s.sessionId))&&['candidate','employer'].includes(s.role)&&Number.isSafeInteger(s.generation)&&s.generation>=0?{owner:s.owner,key:s.owner+':'+s.role+':'+s.generation+':'+(uuid(s.sessionId)?s.sessionId:'')}:null;};
 const same=()=>identity&&current()?.key===identity.key;
 const lang=()=>getLocale()==='km'?1:String(getLocale()).startsWith('zh')?2:0;
 const tr=k=>labels[k]?.[lang()]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
 const live=()=>{const t=now();if(!clock(t)||t<last)return false;last=t;return true;};
 function clear(){pending?.controller.abort();pending=null;challenge=null;notice='';receiptResult=null;receiptClient.sync();preparationClient.sync();}
 function render(){
  const revision=++frame;root.replaceChildren();if(!same())return;
  const valid=()=>revision===frame&&same()&&!dead;
  const section=node('section');section.setAttribute('lang',['en','km','zh-Hans'][lang()]);
  section.append(node('h3',tr('title')),node('p',tr('note')));
  const msg=node('p',(!pending&&isBlocked())?tr('uncertain'):notice?tr(notice):'');msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');section.append(msg);
  const ref=readRef();
  if(recoveryClient(ref)?.sync()){ 
   // Receipt observations are display-only; never clear the durable reservation.
   if(receiptResult&&sameRef(receiptResult.ref,ref)){const detail=node('p',tr(receiptResult.label));detail.setAttribute('role','status');section.append(detail);}
   const b=node('button',tr(ref.phase==='prepare'?'preparationReceipt':'receipt'));b.type='button';b.disabled=Boolean(pending);b.addEventListener('click',()=>valid()&&!b.disabled?reconcile(ref):undefined);section.append(b);
  }
  if(challenge&&!pending&&!isBlocked()){
   const d=challenge.details;section.append(node('p',tr(d.operation)));
   if(d.operation==='link')section.append(node('p',tr('telegramId')+': '+d.telegramUserId));
   if(d.operation==='preferences')section.append(node('p',tr(d.enabled?'enabled':'disabled')),node('p',tr('language')+': '+d.locale));
   const button=(key,fn)=>{const b=node('button',tr(key));b.type='button';b.addEventListener('click',()=>valid()?fn():undefined);return b;};
   section.append(button('approve',()=>confirm()),button('cancel',()=>{challenge=null;notice='';render();}));
  }
  root.append(section);
 }
 function sync(){
  const next=current();
  if(next?.key!==identity?.key){if(pending&&identity)blocked.add(identity.owner);clear();identity=next;}
  if(challenge&&(!live()||last>=challenge.expiresAt)){challenge=null;notice='expired';}
  render();return Boolean(next);
 }
 async function review(input){
  sync();const v=operation(input);
  if(!v||!same()||pending||isBlocked()||!live())return false;
  const started=last;
  receiptResult=null;challenge=null;const p={controller:new AbortController(),owner:identity};pending=p;notice='pending';render();
  const fresh=()=>pending===p&&same()&&!p.controller.signal.aborted;
  try{
   const ref=await recovery.reserve(p.owner.owner,'prepare',null,fresh);
   if(!fresh())return false;
   const response=await (requireAttemptBinding===true?prepareAttempt(Object.freeze({...v,attemptId:ref.attemptId}),p.controller.signal):prepare(v,p.controller.signal));
   const r=response&&Object.freeze({...response});
   if(!fresh()){blocked.add(p.owner.owner);return false;}
   if(r?.status==='uncertain'){blocked.add(p.owner.owner);return false;}
   // Only a definite response may release this exact reservation.
   if(r?.status==='denied'&&requireAttemptBinding!==true){await recovery.clearConfirmed(p.owner.owner,ref,fresh);notice='denied';return false;}
   // A duplicate attempt can be denied while an older durable record exists.
   // In bound mode retain the reservation for all non-exact outcomes.
   if(r?.status!=='challenge'||!uuid(r.challengeId)||!clock(r.expiresAt)||
    (requireAttemptBinding===true&&(r.attemptId!==ref.attemptId||r.challengeId===ref.attemptId||Reflect.ownKeys(r).length!==5||!['status','attemptId','challengeId','expiresAt','details'].every(k=>Object.hasOwn(r,k))))){blocked.add(p.owner.owner);return false;}
   const received=Object.freeze({challengeId:r.challengeId,expiresAt:r.expiresAt,details:Object.freeze({...r.details})});
   if(requireAttemptBinding===true&&(!live()||received.expiresAt<=last||received.expiresAt>started+300000||!detailsMatch(received.details,v))){blocked.add(p.owner.owner);return false;}
   await recovery.clearConfirmed(p.owner.owner,ref,fresh);
   if(!fresh()||!live()||received.expiresAt<=last||received.expiresAt>started+300000||!detailsMatch(received.details,v)){notice='denied';return false;}
   challenge=Object.freeze({input:v,...received});notice='';return true;
  }catch{blocked.add(p.owner.owner);return false;}
  finally{if(fresh()){pending=null;render();}else if(pending===p){sync();}}
 }
 async function confirm(){
  if(!same()||pending||!challenge||isBlocked())return false;
  if(!live()||last>=challenge.expiresAt){challenge=null;notice='expired';render();return false;}
  const c=challenge;challenge=null;const p={controller:new AbortController(),owner:identity};pending=p;notice='pending';render();
  const fresh=()=>pending===p&&same()&&!p.controller.signal.aborted;
  try{
   // The host must obtain a trusted approval reference; this view never
   // fabricates one, passes a consent boolean or performs the mutation.
   const ref=await recovery.reserve(p.owner.owner,'confirm',c.challengeId,fresh);
   if(!fresh())return false;
   if(!live()||last>=c.expiresAt){await recovery.clearConfirmed(p.owner.owner,ref,fresh);notice='expired';return false;}
   const response=await approve(Object.freeze({...c.input,challengeId:c.challengeId}),p.controller.signal);
   const r=response&&Object.freeze({...response});
   if(!fresh()){blocked.add(p.owner.owner);return false;}
   if(r?.status==='uncertain'){blocked.add(p.owner.owner);return false;}
   if(r?.status==='denied'&&requireAttemptBinding!==true){await recovery.clearConfirmed(p.owner.owner,ref,fresh);notice='denied';return false;}
   if(requireAttemptBinding===true&&(!r||Reflect.ownKeys(r).length!==3||!['status','confirmationId','expiresAt'].every(k=>Object.hasOwn(r,k)))){blocked.add(p.owner.owner);return false;}
   if(r?.status!=='confirmed'||r.confirmationId!==c.challengeId||!clock(r.expiresAt)||!live()||r.expiresAt<=last||r.expiresAt>c.expiresAt){blocked.add(p.owner.owner);return false;}
   await recovery.clearConfirmed(p.owner.owner,ref,fresh);
   if(!fresh())return false;
   notice='confirmed';return true;
  }catch{blocked.add(p.owner.owner);return false;}
  finally{if(fresh()){pending=null;render();}else if(pending===p){sync();}}
 }
 async function reconcile(ref){
  const client=recoveryClient(ref),preparation=ref?.phase==='prepare';
  if(!same()||pending||!sameRef(readRef(),ref)||!client?.sync())return false;
  const p={controller:new AbortController(),owner:identity};pending=p;receiptResult=null;notice='pending';render();
  const fresh=()=>pending===p&&same()&&!p.controller.signal.aborted&&sameRef(readRef(),ref);
  try{
   const r=await client.lookup(preparation?{attemptId:ref.attemptId}:{challengeId:ref.challengeId},p.controller.signal);
   if(!fresh())return false;
   const label=r.status===(preparation?'preparation-recorded':'confirmation-recorded')?(preparation?'preparationRecorded':'recorded'):r.status==='unconfirmed'?(preparation?'preparationAbsent':'absent'):'receiptUnavailable';
   receiptResult=Object.freeze({ref,label});notice='';return label==='recorded'||label==='preparationRecorded';
  }catch{if(fresh()){receiptResult=Object.freeze({ref,label:'receiptUnavailable'});notice='';}return false;}
  finally{if(pending===p){pending=null;if(!same()){sync();}else{notice='';render();}}}
 }
 function destroy(){if(pending&&identity)blocked.add(identity.owner);dead=true;clear();receiptClient.destroy();preparationClient.destroy();identity=null;render();}
 sync();return Object.freeze({review,sync,destroy});
}
// Reservations survive reloads and serialize cooperating tabs. No automatic
// recovery release for ambiguous results. Receipt observations never clear
// reservations or authorize retry. Attempt-bound preparation is opt-in for
// review only; real transport and trusted approval remain release gates.

// Closed composition for the authenticated HTTP transport. The caller cannot
// override preparation, inject a legacy fallback, or disable attempt binding.
// Approval remains an independent trusted dependency, not a browser flag.
export function createTelegramIntegratedConfirmationView({enabled=false,document,root,getSession,getLocale,approve,now=Date.now,getStorage,getLocks,makeId,origin,ensureSession,fetchImpl=globalThis.fetch}={}){
 const disabled=()=>Object.freeze({review:async()=>false,sync:()=>false,destroy:()=>{}});
 if(enabled!==true||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||![getSession,ensureSession,fetchImpl,approve,now].every(f=>typeof f==='function'))return disabled();
 const client=createTelegramPreparationClient({enabled:true,origin,getSession,ensureSession,fetchImpl,now});
 const view=createTelegramConfirmationView({enabled:true,document,root,getSession,getLocale,approve,now,getStorage,getLocks,makeId,origin,ensureSession,fetchImpl,
  requireAttemptBinding:true,allowReceipt:true,allowPreparationReceipt:true,prepareAttempt:client.prepareAttempt});
 let dead=false;
 return Object.freeze({
  review:async input=>!dead&&client.sync()?view.review(input):false,
  sync:()=>{if(dead)return false;const active=client.sync();const visible=view.sync();return active&&visible;},
  destroy:()=>{if(dead)return;dead=true;client.destroy();view.destroy();}
 });
}
// No hosted mount. Durable admission, actual provider verification and
// independently trusted approval transport must pass before activation.

// Closed end-to-end browser composition. Both submission transports are fixed;
// neither is replaceable by a host approval callback or legacy preparation.
// The server must independently resolve and verify existing approval evidence.
export function createTelegramFullyIntegratedConfirmationView({enabled=false,document,root,getSession,getLocale,now=Date.now,getStorage,getLocks,makeId,origin,ensureSession,fetchImpl=globalThis.fetch}={}){
 const disabled=()=>Object.freeze({review:async()=>false,sync:()=>false,destroy:()=>{}});
 if(enabled!==true||!root||typeof document?.createElement!=='function'||typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||![getSession,ensureSession,fetchImpl,now].every(f=>typeof f==='function'))return disabled();
 const approval=createTelegramTrustedApprovalClient({enabled:true,origin,getSession,ensureSession,fetchImpl,now});
 const view=createTelegramIntegratedConfirmationView({enabled:true,document,root,getSession,getLocale,now,getStorage,getLocks,makeId,origin,ensureSession,fetchImpl,approve:approval.approve});
 let dead=false;
 return Object.freeze({
  review:async input=>!dead&&approval.sync()?view.review(input):false,
  sync:()=>{if(dead)return false;const active=approval.sync();const visible=view.sync();return active&&visible;},
  destroy:()=>{if(dead)return;dead=true;approval.destroy();view.destroy();}
 });
}
// Still review-only. No hosted mount or independent evidence provider is
// supplied by this composition. Confirmation is not an account mutation.
