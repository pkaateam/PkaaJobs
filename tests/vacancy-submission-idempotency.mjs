import assert from 'node:assert/strict';
import {createVacancySubmissionIdentity} from '../client/vacancy-submission-idempotency.mjs';

const ids=[
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000004'
];
let created=0;
const identity=createVacancySubmissionIdentity({createId:()=>ids[created++]});
const owner='10000000-0000-4000-8000-000000000001';
const payload={company_id:'20000000-0000-4000-8000-000000000001',title:'Site Engineer',description:'Synthetic vacancy',location:'Phnom Penh'};
const request={owner,generation:7,destination:'pending',payload};

const first=identity.acquire(request);
assert.equal(first,ids[0]);
assert.equal(identity.acquire(request),first,'An unchanged retry must reuse the original UUID');
assert.equal(created,1,'An unchanged retry must not allocate another UUID');
assert.throws(()=>identity.acquire({...request,payload:{...payload,title:'Different vacancy'}}),/awaiting confirmation/,'Do not abandon an uncertain submission by silently allocating another UUID');
assert.throws(()=>identity.acquire({...request,destination:'draft'}),/awaiting confirmation/,'Changing the destination must not fork an uncertain submission');
assert.equal(identity.confirm({owner,generation:7,id:ids[1]}),false,'An unrelated confirmation must not clear the pending identity');
assert.equal(identity.confirm({owner,generation:7,id:first}),true,'Only the matching confirmed submission clears the identity');

const next=identity.acquire({...request,payload:{...payload,title:'Different vacancy'}});
assert.equal(next,ids[1],'A changed submission can start after the prior one is confirmed');
assert.equal(identity.confirm({owner,generation:7,id:next}),true);
assert.equal(identity.acquire({...request,owner:'10000000-0000-4000-8000-000000000002'}),ids[2],'A different account receives a separate identity');
assert.equal(identity.acquire({...request,generation:8}),ids[3],'A new authenticated session receives a separate identity');
assert.throws(()=>identity.acquire({...request,generation:-1}),/Invalid vacancy submission identity/);
assert.throws(()=>identity.acquire({...request,destination:'approved'}),/Invalid vacancy submission identity/);
identity.reset();
console.log('PASS vacancy submission retry identity: stable UUID, immutable uncertain payload, owner/session isolation and explicit confirmation');
