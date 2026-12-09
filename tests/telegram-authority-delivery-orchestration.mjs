// Synthetic-only verification; no network or database credentials.
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {createTelegramAuthorityDeliveryOrchestrator as create} from '../server/proposals/telegram-authority-delivery-orchestrator.mjs';
import {createTelegramAuthorityReservationStore} from '../server/proposals/telegram-authority-reservation-store.mjs';
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const issuer='synthetic-authority',audience='pkaajobs.telegram.authority-revocation.v1',revokedAt=1700000000000;
const event={issuer,audience,eventId:'00000000-0000-4000-8000-000000000001',challengeId:'00000000-0000-4000-8000-000000000002',userId:'00000000-0000-4000-8000-000000000003',sessionId:'00000000-0000-4000-8000-000000000004',role:'candidate',operation:'unlink',operationDigest:'a'.repeat(64),source:'authority-challenge-cancellation',revokedAt};
const fields=['issuer','audience','eventId','challengeId','userId','sessionId','role','operation','operationDigest','source','revokedAt'];
const envelope={event,signature:sign(null,Buffer.from(JSON.stringify([audience,...fields.map(k=>event[k])])),privateKey).toString('base64url')};
const config={enabled:true,issuer,publicKey:publicKey.export({type:'spki',format:'pem'}),now:()=>revokedAt+1};
const historical={status:'revocation-recorded',eventId:event.eventId,challengeId:event.challengeId,historicalOnly:true,retryAuthorized:false,accountChangeConfirmed:false};
const identity={capability:'pkaa_telegram_authority_reserve',login:'fixture_reservation',capability_login:false,login_enabled:true,member:true,extra_login_memberships:false,extra_capability_memberships:false,database_owner:false,clean_context:true};
for(const flag of ['super','bypass','createrole','createdb','replication','inherit']){identity['capability_'+flag]=false;identity['login_'+flag]=false;}
function fixture({admission='reserved',commitFails=false,releaseFails=false,alterScope=false}={}){
 const queries=[],releases=[];
 const store=createTelegramAuthorityReservationStore({...config,expectedLogin:identity.login,connect:async()=>({
  query:async(q,p)=>{
   queries.push(q);
   if(q.startsWith('select current_user'))return {rows:[identity]};
   if(q.startsWith('select private.telegram_admit_authority_delivery')){
    assert.equal(p[0],event.eventId);assert.equal(p[1],event.challengeId);assert.match(p[2],/^[0-9a-f]{64}$/);
    return {rows:[{reservation:['reserved','existing'].includes(admission)?{status:admission,eventId:alterScope?event.userId:p[0],challengeId:p[1],deliveryDigest:p[2]}:{status:admission}}]};
   }
   if(q==='commit'&&commitFails)throw Error('Lost acknowledgement');
   return {command:q.toUpperCase()};
  },release:async discard=>{releases.push(discard);if(releaseFails)throw Error('Lost connection');}
 })});
 return {store,queries,releases};
}
for(const [options,expected] of [[{},'reserved'],[{admission:'existing'},'existing'],[{admission:'conflict'},'conflict'],[{commitFails:true},'uncertain'],[{releaseFails:true},'uncertain'],[{alterScope:true},'unavailable']]){
 const f=fixture(options);assert.deepEqual(await f.store.reserve(envelope),{status:expected});
 assert.equal(f.queries.includes('commit'),['reserved','uncertain'].includes(expected));
 if(expected==='reserved')assert.deepEqual(f.releases,[false]);
}
{
 const f=fixture();assert.deepEqual(await f.store.reserve({...envelope,event:{...event,role:'employer'}}),{status:'denied'});assert.equal(f.queries.length,0);
}
function flow(admission,read=historical,{throwApply=false}={}){
 const calls=[];
 const service=create({...config,reservation:{reserve:async()=>{calls.push('reserve');return {status:admission};}},cancellation:{apply:async()=>{calls.push('apply');if(throwApply)throw Error('Unknown commit');return {status:'recorded'};}},receipt:{lookup:async()=>{calls.push('lookup');return read;}}});
 return {service,calls};
}
for(const [admission,expected,calls] of [['reserved','revocation-recorded',['reserve','apply','lookup']],['existing','revocation-recorded',['reserve','lookup']],['uncertain','revocation-recorded',['reserve','lookup']],['conflict','conflict',['reserve']],['unavailable','unavailable',['reserve']]]){
 const f=flow(admission);assert.deepEqual(await f.service.deliver(envelope),{status:expected,retryAuthorized:false});assert.deepEqual(f.calls,calls);
}
for(const read of [null,{...historical,retryAuthorized:true},{...historical,eventId:event.userId},{...historical,status:'unconfirmed'}]){
 const f=flow('reserved',read,{throwApply:true});
 assert.deepEqual(await f.service.deliver(envelope),{status:'unconfirmed',retryAuthorized:false});assert.deepEqual(f.calls,['reserve','apply','lookup']);
}
{
 const f=flow('reserved');assert.deepEqual(await f.service.deliver({...envelope,event:{...event,operation:'link'}}),{status:'denied',retryAuthorized:false});assert.deepEqual(f.calls,[]);
}
{
 let admitted=false,applies=0;
 const service=create({...config,reservation:{reserve:async()=>{if(admitted)return {status:'existing'};admitted=true;return {status:'reserved'};}},cancellation:{apply:async()=>{applies++;}},receipt:{lookup:async()=>historical}});
 await Promise.all(Array.from({length:10},()=>service.deliver(envelope)));assert.equal(applies,1);
}
console.log('PASS synthetic durable reservation and one-shot receipt recovery');
