// Inactive server-side provenance adapter. All dependencies must be bound to
// the same trusted project and locked journal operation. No provider endpoint.
// Never automatically retry an uncertain external write.
export function createBanProvenanceAdapter({readRecord,readProvider,advance,writeProvider,guard,now=Date.now}){
 if([readRecord,readProvider,advance,writeProvider,guard,now].some(x=>typeof x!=='function'))throw Error('Incomplete provenance dependencies');
 const permitted=async(op,action)=>{
  if(await guard(op,action)!==true)throw Error('Ban authority unconfirmed');
 };
 const observed=async(op)=>{
  const r=await readProvider(op.targetId);
  if(!r||r.targetId!==op.targetId||!(r.bannedUntil===null||typeof r.bannedUntil==='string'&&Number.isFinite(Date.parse(r.bannedUntil))))throw Error('Provider state unconfirmed');
  return r.bannedUntil;
 };
 const active=value=>value!==null&&Date.parse(value)>now();
 const record=async op=>{
  const r=await readRecord(op.targetId);
  if(r===null)return null;
  if(!r||r.targetId!==op.targetId||!['pending','confirmed','release_pending','released'].includes(r.state))throw Error('Invalid provenance record');
  return r;
 };
 const step=async(op,name,until=null)=>{
  if(await advance(op,name,until)!==true)throw Error('Provenance transition unconfirmed');
 };
 async function verify(op,expected){
  await permitted(op,expected?'verify_ban':'verify_unban');
  const r=await record(op),until=await observed(op);
  if(expected){
   if(r?.state!=='confirmed'||r.suspendRequestId!==op.requestId||!active(until)||until!==r.observedUntil)throw Error('Ban ownership unconfirmed');
  }else if(r?.state!=='released'||r.restoreRequestId!==op.requestId||active(until))throw Error('Release ownership unconfirmed');
 }
 async function ensure(op,expected){
  if(op?.action!==(expected?'suspend':'restore')||op.phase!==(expected?'gate_closed':'sessions_revoked'))throw Error('Invalid provenance phase');
  await permitted(op,expected?'ban':'unban');
  const r=await record(op),before=await observed(op);
  if(r?.state==='pending'||r?.state==='release_pending')throw Error('Provider reconciliation required');
  if(expected&&r?.state==='confirmed'){
   return verify(op,true);
  }
  if(!expected&&r?.state==='released'){
   return verify(op,false);
  }
  if(expected){
   if(active(before)||(r!==null&&r.state!=='released'))throw Error('External ban protected');
   await step(op,'prepare_ban');
  }else{
   if(r?.state!=='confirmed'||!active(before)||before!==r.observedUntil)throw Error('External ban protected');
   await step(op,'prepare_release',before);
  }
  // The durable pending record precedes the external write. A timeout or
  // inconsistent response leaves it pending and blocks automatic replay.
  await permitted(op,expected?'ban':'unban');
  if(await observed(op)!==before)throw Error('Provider state changed');
  const result=await writeProvider(op.targetId,expected);
  if(result!==true)throw Error('Provider write unconfirmed');
  const after=await observed(op);
  if(active(after)!==expected)throw Error('Provider write unconfirmed');
  await step(op,expected?'confirm_ban':'confirm_release',expected?after:null);
  await verify(op,expected);
 }
 return Object.freeze({
  ensureAuthBanned:op=>ensure(op,true),ensureAuthUnbanned:op=>ensure(op,false),
  assertAuthBanned:op=>verify(op,true),assertAuthUnbanned:op=>verify(op,false)
 });
}
