// Disposable, real provider logout acceptance. No hosted calls or suspension.
import assert from 'node:assert/strict';
import {isUxR20DisposablePush} from './ux-r20-disposable-branch.mjs';
import {randomUUID} from 'node:crypto';
export async function verifyCommunicationSessionRevocation({actor,employer,applicationId,comm,verifyCredential,revokeStorageOwnerSession,db}){
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.ok((['refs/heads/develop/build-006-authentication','refs/heads/develop/can-r07-c08-c03-b03-o-body-boundary'].includes(process.env.GITHUB_REF)||isUxR20DisposablePush(process.env)),'Unapproved disposable CI branch');
 const claims=await verifyCredential(actor.token);
 assert.equal(claims.sub,actor.id);assert.match(claims.session_id,/^[0-9a-f-]{36}$/i);
 const thread={applicationId,before:null,limit:25};
 const before=await comm(actor,'/communication/application-thread',thread);
 assert.equal(before.status,200);const history=(await before.json()).messages;
 // Native candidate-send acceptance now creates a bidirectional history.
 // Preserve participant isolation and select only an incoming message to mark read.
 assert.ok(Array.isArray(history)&&history.length>0&&history.every(m=>m.application_id===applicationId&&[actor.id,employer.id].includes(m.sender_id)));
 const incoming=history.find(m=>m.sender_id===employer.id);
 assert.ok(incoming,'Expected an incoming employer message for logout acceptance');
 const revokedRequest=randomUUID();
 const routes=[
  ['/communication/application-thread',thread],
  ['/communication/application-inbox',{before:null,limit:25}],
  ['/communication/application-safety',{applicationId,action:'status'}],
  ['/communication/application-read',{applicationId,messageIds:[incoming.id]}]
 ];
 for(const [path,input] of routes){
  const positive=await comm(actor,path,input);assert.equal(positive.status,200);await positive.body?.cancel();
 }
 // Actual global logout revokes the refresh token; database session absence
 // must be independently confirmed even if the access JWT is still valid.
 await revokeStorageOwnerSession();
 await db.assertCommunicationSessionRevoked({id:actor.id,sessionId:claims.session_id});
 for(const [path,input] of [...routes,
  ['/communication/application-receipt',{applicationId,requestId:revokedRequest}],
  ['/communication/application-messages',{applicationId,requestId:revokedRequest,body:'Synthetic revoked-session message'}],
  ['/communication/application-safety',{applicationId,action:'block'}]
 ]){
  const denied=await comm(actor,path,input);
  assert.ok([401,403,503].includes(denied.status),'Revoked session admitted to '+path);await denied.body?.cancel();
 }
 const counterpart=await comm(employer,'/communication/application-thread',thread);
 assert.equal(counterpart.status,200);assert.deepEqual((await counterpart.json()).messages,history);
 await db.assertCommunicationSessionRevoked({id:actor.id,sessionId:claims.session_id,applicationId});
 console.log('PASS real provider logout removes scoped Auth session; seven restricted requests denied, counterpart history and block state preserved');
}
