// Server-only request authorization and rate limit composition proposal.
// Connect must supply an isolated session-mode database client. This module
// exposes no database details, credentials or rate-limit rows to callers.
import {createVerifiedTransaction} from './verified-admin-transaction.mjs';
import {withAccountTargetLock} from './account-access-journal-adapter.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function createAdministratorRequestAuthorizer({connect,verifyCredential,now=Date.now}){
 if(typeof connect!=='function'||typeof verifyCredential!=='function')throw Error('Trusted request authorization dependencies required');
 const transaction=createVerifiedTransaction({verifyCredential,now,requireLiveSession:true});
 // Use one combined check and consume operation, binding the rate-limit
 // debit to the same verified credential, not a user-supplied actor ID.
 return async credential=>{
  const claims=await verifyCredential(credential);
  const actorId=claims?.sub;
  if(typeof actorId!=='string'||!uuid.test(actorId))throw Error('Administrator identity unconfirmed');
  // The rate counter itself is atomic. The adapter uses the existing
  // dedicated lock owner for connection quarantine/disposal guarantees.
  return withAccountTargetLock(connect,actorId,client=>transaction(client,credential,actorId,async db=>{
   const result=await db.query('select private.consume_account_access_rate_limit() as allowed');
   if(result?.rows?.length!==1||typeof result.rows[0].allowed!=='boolean')throw Error('Rate limit state unconfirmed');
   return Object.freeze({actorId,allowed:result.rows[0].allowed});
  }));
 };
}
