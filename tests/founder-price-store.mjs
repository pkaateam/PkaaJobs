import assert from 'node:assert/strict';
import {createFounderPriceStore} from '../server/proposals/founder-price-store.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const actor=id(1),credential='synthetic.fixture.token',time=Date.parse('2026-12-03T12:00:00Z');
const request={planId:'featured-weekly',revision:'fixture-1',amount:'12.50',currency:'USD'};
let calls=[],released=[],connections=0,checks=0,deny=false,lateDeny=false,badRow=false,duplicate=false,failCommit=false;
const config={now:()=>time,verifyCredential:async token=>{assert.equal(token,credential);return {sub:actor,session_id:id(2),role:'authenticated',is_anonymous:false,exp:time/1000+60};},connect:async()=>{connections++;return {query:async(sql,params=[])=>{
 calls.push({sql,params});
 if(sql==='begin'||sql==='rollback')return {command:sql.toUpperCase()};
 if(sql==='commit')return {command:failCommit?'ROLLBACK':'COMMIT'};
 if(sql.startsWith('select set_config')||sql.startsWith('select pg_advisory_xact_lock'))return {rows:[{}]};
 if(sql.startsWith('select auth.uid()')){checks++;return {rows:[{actor,active:true,administrator:!deny&&!(lateDeny&&checks===2)}]};}
 if(sql.startsWith('insert into private.business_service_prices')){if(duplicate)throw Error('duplicate');return {rows:[{plan_id:params[0],revision:params[1],currency:params[2],amount:badRow?'0.01':params[3],approved_by:params[4]}]};}
 throw Error('Unexpected SQL');
 },release:async destroy=>released.push(destroy)};}};
const disabled=createFounderPriceStore(config);await assert.rejects(()=>disabled(credential,actor,request));assert.equal(connections,0);
const store=createFounderPriceStore({...config,enabled:true});
const result=await store(credential,actor,request);
assert.deepEqual(result,{...request,recorded:true,published:false,checkoutEnabled:false,entitlementGranted:false});
assert.deepEqual(calls.find(c=>c.sql.startsWith('insert into')).params,[request.planId,request.revision,request.currency,request.amount,actor]);
assert.deepEqual(released,[false]);assert.equal(calls.at(-1).sql,'commit');
assert.ok(!calls.some(c=>/^(update|delete) /i.test(c.sql)));
for(const scenario of ['deny','lateDeny','badRow','duplicate','failCommit']){
 calls=[];released=[];checks=0;deny=lateDeny=badRow=duplicate=failCommit=false;
 if(scenario==='deny')deny=true;
 if(scenario==='lateDeny')lateDeny=true;
 if(scenario==='badRow')badRow=true;
 if(scenario==='duplicate')duplicate=true;
 if(scenario==='failCommit')failCommit=true;
 await assert.rejects(()=>store(credential,actor,request));
 assert.equal(calls.at(-1).sql,'rollback');assert.deepEqual(released,[true]);
 if(scenario==='deny')assert.ok(!calls.some(c=>c.sql.startsWith('insert into')));
}
const count=connections;
for(const invalid of [{...request,amount:'0'},{...request,amount:12.5},{...request,amount:'-1'},{...request,revision:'invalid revision'},{...request,currency:'EUR'},{...request,planId:'free-employer'}])await assert.rejects(()=>store(credential,actor,invalid));
assert.equal(connections,count);
console.log('PASS founder price revision storage, administrator authorization, duplicate rollback, no publication or automatic activation');
