import assert from 'node:assert/strict';
import {createTelegramPublicVacancyReader as create} from '../server/proposals/telegram-public-vacancies.mjs';
const now=()=>Date.parse('2026-12-03T00:00:00Z');
const publishableKey='sb_publishable_synthetic_fixture';
const publicRow={id:'00000000-0000-4000-8000-000000000001',title:'Site Engineer',location:'Phnom Penh',employment_type:'Full-time',status:'approved',expires_at:null,companies:{name:'Synthetic Company',verification_status:'verified',owner_id:'private'},private_cv:'private'};
let calls=0;
const fetchImpl=async(url,options)=>{
 calls++;
 const u=new URL(url);
 assert.equal(u.origin,'https://oqpnpmlhmkrdrncczjgp.supabase.co');assert.equal(u.pathname,'/rest/v1/jobs');
 assert.equal(u.searchParams.get('status'),'eq.approved');assert.equal(u.searchParams.get('companies.verification_status'),'eq.verified');
 assert.equal(u.searchParams.get('title'),'ilike.*Engineer*');assert.equal(u.searchParams.get('limit'),'5');
 assert.equal(options.method,'GET');assert.equal(options.redirect,'error');assert.equal(options.headers.apikey,publishableKey);assert.equal(options.headers.Authorization,undefined);
 return new Response(JSON.stringify([publicRow,{...publicRow,status:'draft'},{...publicRow,expires_at:'2020-01-01'},{...publicRow,companies:{verification_status:'pending'}},{...publicRow,title:'Cashier'}]));
};
const opts={enabled:true,publishableKey,fetchImpl,now};
await assert.rejects(create({...opts,enabled:false})({query:'Engineer'}),/unavailable/);
await assert.rejects(create({...opts,publishableKey:'sb_secret_fixture'})({query:'Engineer'}),/unavailable/);
for(const query of ['a,b','a*','a%','a_b','a)or(','x'.repeat(81)])await assert.rejects(create(opts)({query}),/unavailable/);
assert.equal(calls,0);
const rows=await create(opts)({query:'Engineer'});assert.equal(calls,1);assert.equal(rows.length,1);
assert.deepEqual(Object.keys(rows[0]).sort(),['companies','employment_type','expires_at','id','location','status','title']);
assert.deepEqual(Object.keys(rows[0].companies).sort(),['name','verification_status']);
await assert.rejects(create({...opts,fetchImpl:async()=>new Response('not json')})(),/unavailable/);
await assert.rejects(create({...opts,fetchImpl:async()=>new Response(JSON.stringify(Array(6).fill(publicRow)))})(),/unavailable/);
await assert.rejects(create({...opts,fetchImpl:async()=>{throw Error('private failure details')}})(),error=>error.message==='Public vacancies unavailable');
console.log('PASS Telegram public vacancy reader synthetic HTTP fixtures; no hosted requests');

const filtered=await create({...opts,fetchImpl:async url=>{
 const p=new URL(url).searchParams;
 assert.equal(p.get('location'),'ilike.*Phnom Penh*');assert.equal(p.get('employment_type'),'eq.Full-time');
 return new Response(JSON.stringify([publicRow,{...publicRow,location:'Siem Reap'},{...publicRow,employment_type:'Part-time'}]));
}})({query:'Engineer',location:'Phnom Penh',employmentType:'Full-time'});
assert.equal(filtered.length,1);assert.equal(filtered[0].location,'Phnom Penh');
await assert.rejects(create(opts)({location:'a*'}),/unavailable/);
await assert.rejects(create(opts)({employmentType:'Full-time,Part-time'}),/unavailable/);
