// Review-only synthetic regression. No external connection or hosted credentials.
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {createTelegramAuthorityRevocationReceiptStore} from '../server/proposals/telegram-authority-revocation-receipt-store.mjs';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const issuer='synthetic-authority',login='synthetic_receipt_login';
const audience='pkaajobs.telegram.authority-revocation.v1';
const revokedAt=1700000000000;
const event={issuer,audience,eventId:'00000000-0000-4000-8000-000000000001',challengeId:'00000000-0000-4000-8000-000000000002',userId:'00000000-0000-4000-8000-000000000003',sessionId:'00000000-0000-4000-8000-000000000004',role:'candidate',operation:'link',operationDigest:'a'.repeat(64),source:'authority-challenge-cancellation',revokedAt};
const fields=['issuer','audience','eventId','challengeId','userId','sessionId','role','operation','operationDigest','source','revokedAt'];
const envelope={event,signature:sign(null,Buffer.from(JSON.stringify([audience,...fields.map(k=>event[k])]),'utf8'),privateKey).toString('base64url')};
const receipt={status:'revocation-recorded',eventId:event.eventId,challengeId:event.challengeId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
const identity={capability:'pkaa_telegram_authority_receipt',login,capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
for(const flag of ['super','bypass','createrole','createdb','replication','inherit']){identity['capability_'+flag]=false;identity['login_'+flag]=false;}
const unavailable={status:'unavailable'};
function fixture({enabled=true,dbReceipt=receipt,dbIdentity=identity,rollbackFails=false,releaseFails=false,clock=()=>revokedAt+1}={}){
 const calls=[],releases=[];let connections=0;
 const store=createTelegramAuthorityRevocationReceiptStore({enabled,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),expectedLogin:login,now:clock,connect:async()=>{
  connections++;
  return {query:async(sql,args)=>{
   calls.push({sql,args});
   if(sql.startsWith('select current_user'))return {rows:[dbIdentity]};
   if(sql.startsWith('select private.telegram_read_authority_revocation('))return {rows:[{receipt:dbReceipt}]};
   if(sql==='rollback')return {command:rollbackFails?'UNKNOWN':'ROLLBACK'};
   if(sql==='begin')return {command:'BEGIN'};
   if(sql.startsWith('set '))return {command:'SET'};
   throw Error('Unexpected statement');
  },release:async(discard)=>{releases.push(discard);if(releaseFails)throw Error('Synthetic release failure');}};
 }});
 return {store,calls,releases,connections:()=>connections};
}
{
 const f=fixture();const actual=await f.store.lookup(envelope);
 assert.deepEqual(actual,receipt);assert.ok(Object.isFrozen(actual));
 assert.equal(f.connections(),1);
 assert.deepEqual(f.calls.slice(1,5).map(c=>c.sql),['begin','set transaction isolation level read committed read only',"set local statement_timeout = '5s'","set local lock_timeout = '3s'"]);
 assert.deepEqual(f.calls[5].args,[event.eventId,event.challengeId,event.userId,event.sessionId,event.role,event.operation,event.operationDigest,event.issuer,envelope.signature,new Date(revokedAt).toISOString()]);
 assert.equal(f.calls.length,7);assert.equal(f.calls[6].sql,'rollback');assert.deepEqual(f.releases,[false]);
}
for(const dbReceipt of [{...receipt,retryAuthorized:true},{...receipt,accountChangeConfirmed:true},{...receipt,historicalOnly:false},{...receipt,eventId:event.userId},{...receipt,signature:envelope.signature},null]){
 const f=fixture({dbReceipt});assert.deepEqual(await f.store.lookup(envelope),unavailable);
 assert.equal(f.calls.at(-1).sql,'rollback');assert.deepEqual(f.releases,[true]);
}
for(const status of ['unconfirmed','revocation-recorded']){
 const f=fixture({dbReceipt:{...receipt,status}});assert.deepEqual(await f.store.lookup(envelope),{...receipt,status});
}
{
 const f=fixture({dbReceipt:unavailable});assert.deepEqual(await f.store.lookup(envelope),unavailable);assert.deepEqual(f.releases,[false]);
}
for(const opts of [{enabled:false},{clock:()=>revokedAt-1}]){
 const f=fixture(opts);assert.deepEqual(await f.store.lookup(envelope),unavailable);assert.equal(f.connections(),0);
}
{
 const f=fixture();assert.deepEqual(await f.store.lookup({...envelope,event:{...event,operation:'unlink'}}),unavailable);
 assert.equal(f.connections(),0);
}
for(const dbIdentity of [{...identity,capability:'pkaa_telegram_authority_revoke'},{...identity,clean_context:false},{...identity,extra_login_memberships:true},{...identity,login_bypass:true}]){
 const f=fixture({dbIdentity});assert.deepEqual(await f.store.lookup(envelope),unavailable);
 assert.equal(f.calls.length,1);assert.deepEqual(f.releases,[true]);
}
{
 const f=fixture({rollbackFails:true});assert.deepEqual(await f.store.lookup(envelope),unavailable);assert.deepEqual(f.releases,[true]);
}
{
 const f=fixture({releaseFails:true});assert.deepEqual(await f.store.lookup(envelope),unavailable);
}
console.log('Synthetic authority receipt read-only regression passed');
