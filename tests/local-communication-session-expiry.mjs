// Actual provider-issued fixture token and marker-verified local DB only.
// No suspension mutation, hosted traffic, or token material in diagnostics.
import assert from 'node:assert/strict';
import {isUxR20DisposablePush} from './ux-r20-disposable-branch.mjs';
import {randomUUID} from 'node:crypto';
export async function verifyCommunicationSessionExpiry({db,employer,applicationId,requestId,messageId,comm,verifyCredential}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.ok((['refs/heads/develop/build-006-authentication','refs/heads/develop/can-r07-c08-c03-b03-o-body-boundary'].includes(process.env.GITHUB_REF)||isUxR20DisposablePush(process.env)),'Unapproved disposable CI branch');
 const claims=await verifyCredential(employer.token);
 assert.equal(claims.sub,employer.id);
 assert.match(claims.session_id,/^[0-9a-f-]{36}$/i);
 const attemptedRequest=randomUUID();
 const thread={applicationId,before:null,limit:25};
 const receipt={applicationId,requestId};
 const routes=[
  ['/communication/application-thread',thread],
  ['/communication/application-inbox',{before:null,limit:25}],
  ['/communication/application-receipt',receipt],
  ['/communication/application-safety',{applicationId,action:'block'}],
  ['/communication/application-messages',{applicationId,requestId:attemptedRequest,body:'Synthetic expired session write'}],
  ['/communication/application-safety',{applicationId,action:'status'}]
 ];
 const inboxBefore=await comm(employer,routes[1][0],routes[1][1]);
 assert.equal(inboxBefore.status,200);await inboxBefore.body?.cancel();
 const safetyBefore=await comm(employer,routes[3][0],{applicationId,action:'status'});
 assert.equal(safetyBefore.status,200);assert.equal((await safetyBefore.json()).ownBlocked,false);
 const before=await comm(employer,routes[0][0],thread);
 assert.equal(before.status,200);
 const history=(await before.json()).messages;
 assert.ok(history.some(m=>m.id===messageId));
 await db.withExpiredCommunicationSession({id:employer.id,sessionId:claims.session_id,work:async()=>{
  for(const [path,input] of routes){
   const response=await comm(employer,path,input);
   assert.ok([401,403,503].includes(response.status),'Expired session admitted to '+path);
   await response.body?.cancel();
  }
 }});
 const inboxAfter=await comm(employer,routes[1][0],routes[1][1]);
 assert.equal(inboxAfter.status,200);await inboxAfter.body?.cancel();
 const after=await comm(employer,routes[0][0],thread);
 assert.equal(after.status,200);assert.deepEqual((await after.json()).messages,history);
 const confirmed=await comm(employer,routes[2][0],receipt);
 assert.equal(confirmed.status,200);assert.equal((await confirmed.json()).messageId,messageId);
 const absent=await comm(employer,routes[2][0],{applicationId,requestId:attemptedRequest});
 assert.equal(absent.status,200);assert.equal((await absent.json()).status,'unconfirmed');
 const block=await comm(employer,routes[3][0],{applicationId,action:'status'});
 assert.equal(block.status,200);assert.equal((await block.json()).ownBlocked,false);
 console.log('PASS real provider session expiry denies six restricted requests; unchanged message history, no block, restored fixture expiry');
}
