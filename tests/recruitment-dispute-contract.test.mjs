import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateDisputeIntake as intake,validateDisputeTransition as transition} from '../server/proposals/recruitment-dispute-contract.mjs';
const fixture={applicationId:'00000000-0000-4000-8000-000000000001',category:'application_process',reason:' Synthetic concern '};
test('bounded intake and no actor override',()=>{
 assert.deepEqual(intake(fixture),{...fixture,reason:'Synthetic concern'});
 for(const x of [null,[],{...fixture,ownerId:fixture.applicationId},{...fixture,category:'harassment'},{...fixture,messageId:fixture.applicationId},{...fixture,reason:' '},{...fixture,reason:'x'.repeat(1001)},{...fixture,reason:'a\u0000b'},{...fixture,applicationId:'bad'}])assert.throws(()=>intake(x));
});
test('explicit human review lifecycle, no reopen or sanctions',()=>{
 assert.deepEqual(transition('pending','in_review',true),{from:'pending',to:'in_review'});
 for(const to of ['resolved','dismissed'])assert.equal(transition('in_review',to,true).to,to);
 for(const [a,b,c] of [['pending','resolved',true],['resolved','in_review',true],['in_review','suspend',true],['pending','in_review',false]])assert.throws(()=>transition(a,b,c));
});
