// REVIEW ONLY. A durable browser interlock, not an authorization decision.
// Store opaque recovery references only; never tokens, Telegram initData,
// notification preferences, approval references, or operation digests.
// A missing or expired record is not evidence of a failed server operation.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const valid=v=>v&&typeof v==='object'&&!Array.isArray(v)&&Reflect.ownKeys(v).length===3&&Object.hasOwn(v,'attemptId')&&Object.hasOwn(v,'phase')&&Object.hasOwn(v,'challengeId')&&uuid(v.attemptId)&&(
 v.phase==='prepare'&&v.challengeId===null||v.phase==='confirm'&&uuid(v.challengeId));
const same=(a,b)=>valid(a)&&valid(b)&&a.attemptId===b.attemptId&&a.phase===b.phase&&a.challengeId===b.challengeId;
export function createTelegramConfirmationRecovery({getStorage=()=>globalThis.localStorage,getLocks=()=>globalThis.navigator?.locks,makeId=()=>globalThis.crypto.randomUUID()}={}){
 const key=owner=>{if(!uuid(owner))throw Error('Recovery unavailable');return 'pkaajobs:telegram-confirmation-pending:v1:'+owner;};
 function read(owner){
  const raw=getStorage().getItem(key(owner));
  if(raw===null)return null;
  if(typeof raw!=='string'||raw.length>256)throw Error('Recovery unavailable');
  const ref=JSON.parse(raw);if(!valid(ref))throw Error('Recovery unavailable');
  return Object.freeze(ref);
 }
 async function locked(owner,fresh,mutate){
  const locks=getLocks();if(typeof locks?.request!=='function')throw Error('Recovery unavailable');
  let done=false,result;
  await locks.request(key(owner),{mode:'exclusive',ifAvailable:true},lock=>{
   if(!lock||!fresh())throw Error('Recovery unavailable');
   result=mutate();done=true;
  });
  if(!done||!fresh())throw Error('Recovery unavailable');
  return result;
 }
 async function reserve(owner,phase,challengeId,fresh){
  const ref=Object.freeze({attemptId:makeId(),phase,challengeId});
  if(!valid(ref))throw Error('Recovery unavailable');
  return locked(owner,fresh,()=>{
   if(read(owner)!==null)throw Error('Recovery already pending');
   getStorage().setItem(key(owner),JSON.stringify(ref));
   if(!same(read(owner),ref))throw Error('Recovery unconfirmed');
   return ref;
  });
 }
 async function clearConfirmed(owner,ref,fresh){
  return locked(owner,fresh,()=>{
   if(!same(read(owner),ref))throw Error('Recovery reference changed');
   getStorage().removeItem(key(owner));
   if(read(owner)!==null)throw Error('Recovery removal unconfirmed');
   return true;
  });
 }
 return Object.freeze({read,reserve,clearConfirmed});
}
// No time-based removal, manual reset or retry. Unknown outcomes require
// independently authenticated durable receipt reconciliation before release.
