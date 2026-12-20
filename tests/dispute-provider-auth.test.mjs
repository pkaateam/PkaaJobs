import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisputeProviderAuth} from '../server/proposals/dispute-provider-auth.mjs';
const ownerId='00000000-0000-4000-8000-000000000001',sessionId='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003',credential='a.b.c';
const claims={sub:ownerId,session_id:sessionId,role:'authenticated',is_anonymous:false,exp:200};
const live={ownerId,sessionId,active:true,roles:['candidate']};
function fixture(overrides={}){
 return createDisputeProviderAuth({enabled:true,now:()=>100000,getClaims:async t=>{assert.equal(t,credential);return {data:{claims}};},getUser:async t=>{assert.equal(t,credential);return {data:{user:{id:ownerId,is_anonymous:false,user_metadata:{role:'admin'}}}};},readLiveIdentity:async x=>{assert.deepEqual(x,{credential,ownerId,sessionId});return live;},...overrides});
}
test('verified credential and server role ignore user metadata',async()=>{const a=fixture();assert.deepEqual(await a.verifyCredential(credential),claims);assert.deepEqual(await a.readRoles({credential,ownerId,sessionId}),{ownerId,roles:['candidate']});});
for(const [name,override] of [
 ['expired',{getClaims:async()=>({data:{claims:{...claims,exp:100}}})}],
 ['anonymous',{getClaims:async()=>({data:{claims:{...claims,is_anonymous:true}}})}],
 ['subject mismatch',{getUser:async()=>({data:{user:{id:other,is_anonymous:false}}})}],
 ['session mismatch',{readLiveIdentity:async()=>({...live,sessionId:other})}],
 ['revoked',{readLiveIdentity:async()=>({...live,active:false})}],
 ['ambiguous roles',{readLiveIdentity:async()=>({...live,roles:['candidate','employer']})}],
 ['administrator',{readLiveIdentity:async()=>({...live,roles:['admin']})}],
 ['provider failure',{getClaims:async()=>{throw Error('private detail');}}],
 ['database failure',{readLiveIdentity:async()=>{throw Error('private detail');}}],
 ['disabled',{enabled:false}]
])test(name,async()=>assert.equal(await fixture(override).verifyCredential(credential),null));
test('malformed credential and caller identity override',async()=>{const a=fixture();assert.equal(await a.verifyCredential('invalid'),null);assert.equal(await a.readRoles({credential,ownerId:other,sessionId}),null);assert.equal(await a.readRoles({credential,ownerId,sessionId:other}),null);});
