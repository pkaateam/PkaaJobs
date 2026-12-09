import assert from 'node:assert/strict';
import {createCandidateCloudAlerts} from '../client/proposals/candidate-alert-cloud-client.mjs';
const owner='97000000-0000-4000-8000-000000000001',other='97000000-0000-4000-8000-000000000002',id='97000000-0000-4000-8000-000000000003';
const values={keyword:'Site Engineer',industry:'Construction',location:'Phnom Penh',experience:'',frequency:'daily',paused:true};
let session={owner,role:'candidate',generation:1,verified:true},data=[],calls=[],override=null;
const request=async(path,method,body,prefer)=>{
 const u=new URL(path,'https://fixture.invalid'),q=u.searchParams;
 assert.equal(u.pathname,'/rest/v1/candidate_job_alerts');assert.equal(q.get('user_id'),'eq.'+owner);
 calls.push({method,body,prefer,q});
 if(override)return override();
 if(method==='GET')return data;
 assert.equal(prefer,'return=representation');
 if(method==='POST'){assert.deepEqual(body,{user_id:owner,id,...values});data=[body];return data;}
 assert.equal(q.get('id'),'eq.'+id);
 for(const k of Object.keys(values))assert.equal(q.get(k),'eq.'+String(data[0][k]));
 if(method==='PATCH'){data=[{...data[0],...body}];return data;}
 assert.equal(method,'DELETE');const prior=data;data=[];return prior;
};
const make=enabled=>createCandidateCloudAlerts({enabled,getSession:()=>session,request,newId:()=>id});
await assert.rejects(()=>make(false).list(),/unavailable/);assert.equal(calls.length,0);
const client=make(true);
await assert.rejects(()=>client.create(values),/Refresh/);
assert.deepEqual(await client.list(),[]);
await assert.rejects(()=>client.create({...values,paused:false}),/paused/);
await assert.rejects(()=>client.create({...values,user_id:other}),/Invalid/);
assert.equal((await client.create(values)).id,id);
await assert.rejects(()=>client.update(id,{...values,paused:false},true),/Refresh/);
assert.equal((await client.list()).length,1);
await assert.rejects(()=>client.update(id,{...values,paused:false}),/Confirmed/);
assert.equal((await client.update(id,{...values,paused:false},true)).paused,false);
await client.list();await assert.rejects(()=>client.remove(id),/Confirmed/);
await client.remove(id,true);assert.deepEqual(await client.list(),[]);
data=[{id,user_id:other,...values}];await assert.rejects(()=>client.list(),/Invalid/);
data=[{id,user_id:owner,...values},{id,user_id:owner,...values}];await assert.rejects(()=>client.list(),/Duplicate/);
data=Array.from({length:31},()=>({id,user_id:owner,...values}));await assert.rejects(()=>client.list(),/Invalid/);
data=[];await client.list();override=()=>{throw Error('ambiguous');};
await assert.rejects(()=>client.create(values),/ambiguous/);override=null;
await assert.rejects(()=>client.create(values),/Refresh/);
let resolve;override=()=>new Promise(r=>{resolve=r;});
const pending=client.list();session={...session,generation:2};resolve([{id,user_id:owner,...values}]);await assert.rejects(()=>pending,/changed/);
override=null;await client.list();
session={...session,role:'employer'};await assert.rejects(()=>client.list(),/unavailable/);
session={owner,role:'candidate',generation:3,verified:true};await client.list();
override=()=>new Promise(r=>{resolve=r;});const stale=client.create(values);client.clear();resolve([{id,user_id:owner,...values}]);await assert.rejects(()=>stale,/changed/);
console.log('PASS gated candidate alert client: owner scope, CRUD, pause state, stale snapshot filters, session isolation, explicit reload and ambiguous-write denial');

import {reviewCandidateAlertNotification as review} from '../server/proposals/candidate-alert-notification-review.mjs';
{
 const now=1000, options={enabled:true,now};
 const snapshot={account:{owner,role:'candidate',state:'active',expiresAt:2000},alert:{owner,id,paused:false,frequency:'daily'},consent:{owner,channel:'in_app',granted:true,locale:'en'},vacancy:{id:other,published:true,closesAt:2000,matched:true},priorReservation:false};
 const deny={status:'ineligible',deliveryAuthorized:false};
 assert.deepEqual(review(snapshot),deny);
 assert.deepEqual(review(snapshot,{enabled:true}),deny);
 assert.deepEqual(review(snapshot,options),{status:'eligible_for_review',kind:'candidate_job_alert',locale:'en',frequency:'daily',deliveryAuthorized:false});
 for(const [key,patch] of [
 ['account',{role:'employer'}],['account',{state:'suspended'}],['account',{state:'deleted'}],['account',{expiresAt:now}],['account',{owner:other}],
 ['alert',{paused:true}],['alert',{owner:other}],['alert',{frequency:'invalid'}],['alert',{keyword:'private'}],
 ['consent',{granted:false}],['consent',{owner:other}],['consent',{channel:'telegram'}],['consent',{locale:'invalid'}],['consent',{email:'private'}],
 ['vacancy',{published:false}],['vacancy',{matched:false}],['vacancy',{closesAt:now}],['vacancy',{id:null}]
 ])assert.deepEqual(review({...snapshot,[key]:{...snapshot[key],...patch}},options),deny,key+':'+JSON.stringify(patch));
 for(const priorReservation of [true,null,undefined,'false'])assert.deepEqual(review({...snapshot,priorReservation},options),deny);
 for(const locale of ['en','km','zh'])assert.deepEqual(review({...snapshot,consent:{...snapshot.consent,locale}},options),{status:'eligible_for_review',kind:'candidate_job_alert',locale,frequency:'daily',deliveryAuthorized:false});
 assert.deepEqual(review({...snapshot,contact:'private'},options),deny);
 assert.deepEqual(review(null,options),deny);
 console.log('PASS candidate notification review: explicit consent, active owner scope, expiry, pause, publication, prior reservation, minimized output and no delivery authority');
}
