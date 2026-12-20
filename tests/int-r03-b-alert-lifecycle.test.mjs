import test from 'node:test';
import assert from 'node:assert/strict';
import {createCandidateCloudAlerts} from '../client/proposals/candidate-alert-cloud-client.mjs';
const owner='00000000-0000-4000-8000-000000000001';
const id='00000000-0000-4000-8000-000000000002';
const values={keyword:'Synthetic',industry:'',location:'',experience:'',frequency:'daily',paused:true};
function fixture(){
 let session={owner,verified:true,role:'candidate',generation:1},calls=[],reply=[];
 const client=createCandidateCloudAlerts({enabled:true,getSession:()=>session,newId:()=>id,request:async(...args)=>{calls.push(args);if(reply instanceof Error)throw reply;return reply;}});
 return {client,calls,setReply:v=>reply=v,signout:()=>session=null};
}
test('creation requires refresh and paused preferences',async()=>{
 const f=fixture();await assert.rejects(f.client.create(values),/Refresh/);
 await f.client.list();await assert.rejects(f.client.create({...values,paused:false}),/paused/);
 assert.equal(f.calls.length,1);
});
test('confirmed creation requires a new read before another write',async()=>{
 const f=fixture();await f.client.list();f.setReply([{id,user_id:owner,...values}]);
 assert.equal((await f.client.create(values)).id,id);
 await assert.rejects(f.client.create(values),/Refresh/);assert.equal(f.calls.length,2);
});
test('uncertain write does not automatically retry',async()=>{
 const f=fixture();await f.client.list();f.setReply(new Error('synthetic timeout'));
 await assert.rejects(f.client.create(values),/timeout/);
 await assert.rejects(f.client.create(values),/Refresh/);assert.equal(f.calls.length,2);
});
test('signout blocks further requests',async()=>{
 const f=fixture();await f.client.list();f.signout();
 await assert.rejects(f.client.list(),/unavailable/);assert.equal(f.calls.length,1);
});

test('loaded duplicate preferences are rejected without another write',async()=>{
 const f=fixture(),other='00000000-0000-4000-8000-000000000003';
 f.setReply([{id:other,user_id:owner,...values,keyword:'SYNTHETIC',paused:false}]);
 await f.client.list();
 await assert.rejects(f.client.create(values),/Duplicate alert preferences/);
 assert.equal(f.calls.length,1);
 f.setReply([{id,user_id:owner,...values,keyword:'Distinct'}]);
 assert.equal((await f.client.create({...values,keyword:'Distinct'})).keyword,'Distinct');
 assert.equal(f.calls.length,2);
});
test('edit cannot duplicate another row, but pause or resume of the same row is permitted',async()=>{
 const f=fixture(),other='00000000-0000-4000-8000-000000000003';
 f.setReply([{id,user_id:owner,...values},{id:other,user_id:owner,...values,keyword:'Different'}]);
 await f.client.list();
 await assert.rejects(f.client.update(id,{...values,keyword:'DIFFERENT'},true),/Duplicate alert preferences/);
 assert.equal(f.calls.length,1);
 f.setReply([{id,user_id:owner,...values,paused:false}]);
 assert.equal((await f.client.update(id,{...values,paused:false},true)).paused,false);
 assert.equal(f.calls.length,2);
});
