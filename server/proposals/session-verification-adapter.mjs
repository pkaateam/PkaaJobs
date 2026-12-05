// Server-only session verification adapter proposal. No live provider call,
// token collection, Auth-table mutation or deployable endpoint is provided.
// observe must read a trusted, current provider/database session inventory,
// returning ONLY {targetId,remainingSessions}, never raw session credentials.
// revoke, if supplied later, must be a verified supported provider operation.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createSessionVerificationAdapter({observe,guard,revoke}){
 if(typeof observe!=='function'||typeof guard!=='function'||(revoke!==undefined&&typeof revoke!=='function'))throw Error('Trusted session adapter required');
 const valid=op=>op&&typeof op.targetId==='string'&&uuid.test(op.targetId)&&typeof op.actorId==='string'&&uuid.test(op.actorId)&&op.targetId.toLowerCase()!==op.actorId.toLowerCase();
 const requireGuard=async(op,action)=>{
   if(!valid(op)||await guard(op,action)!==true)throw Error('Session operation denied');
 };
 async function remaining(op){
   await requireGuard(op,'verify_sessions');
   const result=await observe(op.targetId);
   await requireGuard(op,'verify_sessions');
   if(!result||result.targetId!==op.targetId||!Number.isSafeInteger(result.remainingSessions)||result.remainingSessions<0)throw Error('Session state unconfirmed');
   return result.remainingSessions;
 }
 async function assertSessionsRevoked(op){
   if(await remaining(op)!==0)throw Error('Session revocation unconfirmed');
 }
 async function revokeAndVerifySessions(op){
   if(!((op?.action==='suspend'&&op.phase==='auth_banned')||(op?.action==='restore'&&op.phase==='begin')))throw Error('Invalid session phase');
   if(await remaining(op)===0)return;
   if(!revoke)throw Error('Supported provider revocation unavailable');
   await requireGuard(op,'revoke_sessions');
   await revoke(op.targetId);
   await assertSessionsRevoked(op);
 }
 return Object.freeze({assertSessionsRevoked,revokeAndVerifySessions});
}
