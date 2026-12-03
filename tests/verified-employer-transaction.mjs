import assert from 'node:assert/strict';
import {createVerifiedEmployerTransaction} from '../server/proposals/verified-employer-transaction.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),session=id(2),company=id(3),token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z');
let mode='normal',calls=[],releases=[],connections=0,checks=0,workCalls=0,now=clock;
const config={now:()=>now,verifyCredential:async value=>{assert.equal(value,token);return {sub:mode==='wrongActor'?id(9):actor,session_id:session,role:'authenticated',is_anonymous:mode==='anonymous',exp:clock/1000+60};},connect:async()=>{connections++;return {query:async(sql,params)=>{
 calls.push({sql,params});
 if(sql==='begin'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql==='commit')return {command:mode==='commitFailure'?'ROLLBACK':'COMMIT'};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select id from auth.users'))return {rows:mode==='missingUser'?[]:[{id:actor}]};
 if(sql.startsWith('select id from auth.sessions')){assert.deepEqual(params,[session,actor]);return {rows:mode==='missingSession'?[]:[{id:session}]};}
 if(sql.startsWith('select user_id'))return {rows:mode==='missingRole'?[]:[{user_id:actor}]};
 if(sql.startsWith('select id from public.companies')){assert.deepEqual(params,[company,actor]);return {rows:mode==='missingCompany'?[]:[{id:company}]};}
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:mode!=='inactive',employer:true,session:!(mode==='lateRevocation'&&checks===2),company:true}]};}
 throw Error('Unexpected query');
 },release:async destroy=>releases.push(destroy)};}};
const work=async()=>{workCalls++;if(mode==='expired')now+=61000;if(mode==='workFailure')throw Error('Private failure');return {status:'quote_review'};};
const disabled=createVerifiedEmployerTransaction(config);await assert.rejects(()=>disabled(token,actor,company,work));assert.equal(connections,0);
const run=createVerifiedEmployerTransaction({...config,enabled:true});
assert.deepEqual(await run(token,actor,company,work),{status:'quote_review'});assert.equal(calls.at(-1).sql,'commit');assert.deepEqual(releases,[false]);assert.equal(checks,2);
assert.deepEqual(calls.slice(2,6).map(c=>c.sql.split(' where ')[0]),['select id from auth.users','select id from auth.sessions','select user_id from public.user_roles','select id from public.companies']);
for(const scenario of ['missingUser','missingSession','missingRole','missingCompany','inactive','lateRevocation','expired','workFailure','commitFailure']){
 mode=scenario;calls=[];releases=[];checks=0;workCalls=0;now=clock;
 await assert.rejects(()=>run(token,actor,company,work));assert.deepEqual(releases,[true]);assert.equal(calls.at(-1).sql,'rollback');
 if(['missingUser','missingSession','missingRole','missingCompany','inactive'].includes(scenario))assert.equal(workCalls,0);
}
now=clock;const before=connections;for(const scenario of ['wrongActor','anonymous']){mode=scenario;await assert.rejects(()=>run(token,actor,company,work));}assert.equal(connections,before);
console.log('PASS verified employer transaction, account/session/role/company locks, expiry, rollback and connection disposal');
