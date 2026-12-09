import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDisputeIntake as make} from '../server/proposals/recruitment-dispute-intake.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const input={applicationId:id(3),category:'vacancy_terms',reason:'Synthetic'};
const session={verified:true,anonymous:false,ownerId:id(1),sessionId:id(2),role:'candidate'};
const config={enabled:true,verifySession:async()=>session,admit:async()=>true,persist:async x=>({status:'recorded',ownerId:x.ownerId,applicationId:x.applicationId,disputeId:id(4),reason:'private'})};
const run=(over={},data=input,token='a.b.c')=>make({...config,...over})(token,data);
test('participant scope and minimal response',async()=>{
 for(const role of ['candidate','employer'])assert.deepEqual(await run({verifySession:async()=>({...session,role})}),{status:201,body:{status:'recorded',disputeId:id(4)}});
});
test('fail closed before persistence',async()=>{
 const persist=async()=>{assert.fail('Unexpected persistence');};
 for(const [over,data,token,status] of [[{enabled:false},input,'a.b.c',503],[{},input,'bad',401],[{verifySession:async()=>({...session,role:'admin'})},input,'a.b.c',403],[{verifySession:async()=>({...session,anonymous:true})},input,'a.b.c',403],[{}, {...input,ownerId:id(9)},'a.b.c',400],[{admit:async()=>false},input,'a.b.c',429]])assert.equal((await run({...over,persist},data,token)).status,status);
});
test('session drift and uncertain persistence',async()=>{
 let n=0;assert.equal((await run({verifySession:async()=>++n===1?session:{...session,sessionId:id(9)},persist:async()=>assert.fail()})).status,403);
 n=0;assert.deepEqual(await run({verifySession:async()=>++n<3?session:{...session,role:'employer'}}),{status:503,body:{status:'outcome_unconfirmed'}});
 for(const [result,status] of [[{status:'denied'},403],[{status:'conflict'},409],[{status:'rate_limited'},429],[{status:'recorded',ownerId:id(9),applicationId:id(3),disputeId:id(4)},503]])assert.equal((await run({persist:async()=>result})).status,status);
 assert.deepEqual(await run({persist:async()=>{throw Error('private');}}),{status:503,body:{status:'outcome_unconfirmed'}});
});
