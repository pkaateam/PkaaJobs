import assert from 'node:assert/strict';
import {createFounderPriceDirectory} from '../server/proposals/founder-price-directory.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),actor=id(1),session=id(2),token='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z'),ts='2026-12-03T11:00:00.000001Z',planId='featured-weekly';
const row=(revision,overrides={})=>({plan_id:planId,revision,currency:'USD',amount:'12.50',approved_at:ts,approved_by:id(99),...overrides});
let rows=[row('z'),row('a'),row('A')],mode='normal',calls=[],checks=0,connections=0,releases=[];
const config={now:()=>clock,verifyCredential:async t=>{assert.equal(t,token);return {sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:clock/1000+60};},connect:async()=>{connections++;return {query:async(sql,params)=>{
 calls.push({sql,params});
 if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
 if(sql.startsWith('select set_config'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:mode!=='denied'&&!(mode==='revoked'&&checks===2)}]};}
 if(sql.startsWith('select plan_id,revision'))return {rows};
 throw Error('Unexpected SQL');
 },release:async destroy=>releases.push(destroy)};}};
await assert.rejects(()=>createFounderPriceDirectory(config)(token,actor,{planId}));assert.equal(connections,0);
const directory=createFounderPriceDirectory({...config,enabled:true});
let page=await directory(token,actor,{planId,limit:2});
assert.deepEqual(page.records.map(r=>r.revision),['z','a']);assert.deepEqual(page.nextCursor,{revision:'a',approved_at:ts});
assert.equal(page.paymentActionsEnabled,false);assert.equal(page.publicationActionsEnabled,false);assert.ok(!JSON.stringify(page).includes(id(99)));
assert.deepEqual(calls.find(c=>c.sql.startsWith('select plan_id,revision')).params,[planId,null,null,null,3]);assert.equal(calls.at(-1).sql,'commit');assert.deepEqual(releases,[false]);
rows=[row('A',{currency:'KHR',amount:'50000'})];page=await directory(token,actor,{planId,cursor:{revision:'a',approved_at:ts},limit:2});assert.equal(page.records[0].currency,'KHR');assert.equal(page.nextCursor,null);
page=await directory(token,actor,{planId,revision:'A'});assert.equal(page.records[0].revision,'A');
rows=[];assert.deepEqual((await directory(token,actor,{planId})).records,[]);
for(const filter of [{planId:'free-employer'},{planId,limit:51},{planId,actorId:actor},{planId,cursor:{revision:'a',approved_at:'bad'}},{planId,revision:'a',cursor:{revision:'z',approved_at:ts}}]){const before=connections;await assert.rejects(()=>directory(token,actor,filter));assert.equal(connections,before);}
for(const invalid of [[row('a'),row('a')],[row('A'),row('a')],[row('a',{amount:'0.00'})],[row('a',{currency:'EUR'})],[row('a',{plan_id:'featured-single'})]]){rows=invalid;await assert.rejects(()=>directory(token,actor,{planId}));assert.equal(calls.at(-1).sql,'rollback');assert.equal(releases.at(-1),true);}
rows=[row('a')];for(const failure of ['denied','revoked']){mode=failure;checks=0;calls=[];await assert.rejects(()=>directory(token,actor,{planId}));assert.equal(calls.at(-1).sql,'rollback');if(failure==='denied')assert.ok(!calls.some(c=>c.sql.startsWith('select plan_id,revision')));}
console.log('PASS private price revision history, exact lookup, USD/KHR, cursor collation, privacy and administrator authorization');
