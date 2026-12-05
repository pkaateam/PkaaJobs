// REVIEW ONLY. No live route, credentials or account mutation.
import {createTelegramConfirmationRecovery} from './telegram-confirmation-recovery.mjs';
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
export function createTelegramConfirmationView({enabled=false,document,root,getSession,getLocale=()=> 'en',prepare,approve,now=Date.now,getStorage,getLocks,makeId}={}){
 if(enabled!==true||!root||typeof document?.createElement!=='function'||![getSession,getLocale,prepare,approve,now].every(f=>typeof f==='function'))return Object.freeze({review:async()=>false,sync:()=>false,destroy:()=>{}});
 let dead=false,identity=null,frame=0,pending=null,challenge=null,notice='',last=0;
 const blocked=new Set();
 const recovery=createTelegramConfirmationRecovery({getStorage,getLocks,makeId});
 function isBlocked(){if(!identity)return true;if(blocked.has(identity.owner))return true;try{return recovery.read(identity.owner)!==null;}catch{return true;}}
 const current=()=>{const s=getSession();return !dead&&s?.verified===true&&uuid(s.owner)&&['candidate','employer'].includes(s.role)&&Number.isSafeInteger(s.generation)&&s.generation>=0?{owner:s.owner,key:s.owner+':'+s.role+':'+s.generation}:null;};
 const same=()=>identity&&current()?.key===identity.key;
 const lang=()=>getLocale()==='km'?1:String(getLocale()).startsWith('zh')?2:0;
 const tr=k=>labels[k]?.[lang()]??k;
 const node=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);return n;};
 const live=()=>{const t=now();if(!clock(t)||t<last)return false;last=t;return true;};
 function clear(){pending?.controller.abort();pending=null;challenge=null;notice='';}
 function render(){
  const revision=++frame;root.replaceChildren();if(!same())return;
  const valid=()=>revision===frame&&same()&&!dead;
  const section=node('section');section.setAttribute('lang',['en','km','zh-Hans'][lang()]);
  section.append(node('h3',tr('title')),node('p',tr('note')));
  const msg=node('p',(!pending&&isBlocked())?tr('uncertain'):notice?tr(notice):'');msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');section.append(msg);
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
  challenge=null;const p={controller:new AbortController(),owner:identity};pending=p;notice='pending';render();
  const fresh=()=>pending===p&&same()&&!p.controller.signal.aborted;
  try{
   const ref=await recovery.reserve(p.owner.owner,'prepare',null,fresh);
   if(!fresh())return false;
   const r=await prepare(v,p.controller.signal);
   if(!fresh()){blocked.add(p.owner.owner);return false;}
   if(r?.status==='uncertain'){blocked.add(p.owner.owner);return false;}
   // Only a definite response may release this exact reservation.
   if(r?.status==='denied'){await recovery.clearConfirmed(p.owner.owner,ref,fresh);notice='denied';return false;}
   if(r?.status!=='challenge'||!uuid(r.challengeId)||!clock(r.expiresAt)){blocked.add(p.owner.owner);return false;}
   const received=Object.freeze({challengeId:r.challengeId,expiresAt:r.expiresAt,details:Object.freeze({...r.details})});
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
   const r=await approve(Object.freeze({...c.input,challengeId:c.challengeId}),p.controller.signal);
   if(!fresh()){blocked.add(p.owner.owner);return false;}
   if(r?.status==='uncertain'){blocked.add(p.owner.owner);return false;}
   if(r?.status==='denied'){await recovery.clearConfirmed(p.owner.owner,ref,fresh);notice='denied';return false;}
   if(r?.status!=='confirmed'||r.confirmationId!==c.challengeId||!clock(r.expiresAt)||!live()||r.expiresAt<=last||r.expiresAt>c.expiresAt){blocked.add(p.owner.owner);return false;}
   await recovery.clearConfirmed(p.owner.owner,ref,fresh);
   if(!fresh())return false;
   notice='confirmed';return true;
  }catch{blocked.add(p.owner.owner);return false;}
  finally{if(fresh()){pending=null;render();}else if(pending===p){sync();}}
 }
 function destroy(){if(pending&&identity)blocked.add(identity.owner);dead=true;clear();identity=null;render();}
 sync();return Object.freeze({review,sync,destroy});
}
// Reservations survive reloads and serialize cooperating tabs. No automatic
// recovery release for ambiguous results. Authenticated server receipts and
// real approval transport remain mandatory before activation.
