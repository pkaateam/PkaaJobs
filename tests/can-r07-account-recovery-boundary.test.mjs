import test from 'node:test';
import assert from 'node:assert/strict';
import {createAccountAccessRecoveryHandlers} from '../server/proposals/account-access-recovery-handlers.mjs';

test('recovered shared composition imports and remains disabled without touching dependencies',async()=>{
 const calls=[];
 const forbidden=name=>async()=>{calls.push(name);throw Error('Disabled boundary touched dependency');};
 const handlers=createAccountAccessRecoveryHandlers({
  origin:'https://fixture.invalid',
  connect:forbidden('database'),
  verifyCredential:forbidden('verification'),
  admin:{getUserById:forbidden('provider read'),updateUserById:forbidden('provider write')},
  authorizeBanOwnership:forbidden('ownership'),
  revokeSessions:forbidden('revocation')
 });
 assert.ok(Object.isFrozen(handlers));
 for(const handler of [handlers.mutation,handlers.reconciliation]){
  const response=await handler(new Request('https://fixture.invalid/',{method:'POST'}));
  assert.equal(response.status,503);
  assert.deepEqual(await response.json(),{status:'unavailable'});
 }
 assert.deepEqual(calls,[]);
});
