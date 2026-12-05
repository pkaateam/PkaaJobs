// Server-only Supabase Auth adapter fragment; not a deployable endpoint.
// Inject a server-configured Supabase admin client and a trusted journal guard.
// The guard must verify actor, target, phase, exclusive lock and ban ownership.
// No credential, raw user record or provider error is returned by this module.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createAuthBanAdapter({admin,guard,now=Date.now}){
 if(typeof admin?.getUserById!=='function'||typeof admin?.updateUserById!=='function'||typeof guard!=='function')throw Error('Trusted Auth adapter required');
 const checkTarget=op=>{
  if(!op||typeof op.targetId!=='string'||!uuid.test(op.targetId)||!uuid.test(op.actorId||'')||op.actorId.toLowerCase()===op.targetId.toLowerCase())throw Error('Invalid target');
 };
 async function read(op){
  checkTarget(op);
  const result=await admin.getUserById(op.targetId);
  const user=result?.data?.user;
  if(result?.error||user?.id!==op.targetId)throw Error('Auth state unconfirmed');
  if(user.banned_until!=null&&typeof user.banned_until!=='string')throw Error('Invalid Auth state');
  const until=user.banned_until==null?null:Date.parse(user.banned_until);
  if(until!==null&&!Number.isFinite(until))throw Error('Invalid Auth state');
  return until!==null&&until>now();
 }
 async function verify(op,expected){
  if(await guard(op,expected?'verify_ban':'verify_unban')!==true)throw Error('Auth operation denied');
  if(await read(op)!==expected)throw Error('Auth state unconfirmed');
 }
 async function change(op,expected){
  checkTarget(op);
  if(op.action!==(expected?'suspend':'restore')||op.phase!==(expected?'gate_closed':'sessions_revoked'))throw Error('Invalid Auth phase');
  if(await guard(op,expected?'ban':'unban')!==true)throw Error('Auth operation denied');
  if(await read(op)!==expected){
   // Confirm journal authority again immediately before the provider mutation.
   if(await guard(op,expected?'ban':'unban')!==true)throw Error('Auth operation denied');
   const result=await admin.updateUserById(op.targetId,{ban_duration:expected?'876000h':'none'});
   if(result?.error||result?.data?.user?.id!==op.targetId)throw Error('Auth change unconfirmed');
  }
  await verify(op,expected);
 }
 return Object.freeze({ensureAuthBanned:op=>change(op,true),ensureAuthUnbanned:op=>change(op,false),
  assertAuthBanned:op=>verify(op,true),assertAuthUnbanned:op=>verify(op,false)});
}
// Deliberately no session-revocation implementation: admin signOut takes
// the target JWT, not a target UUID. Never fabricate one or collect user tokens.
// Live rollout requires a separately approved and verified revocation method,
// durable lock and provider adapter, plus reconciliation of independent bans.
