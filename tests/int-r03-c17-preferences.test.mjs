import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf(' let notificationPreferenceRevision='),end=html.indexOf(' let employerDashboardRevision=',start);
assert.ok(start>=0&&end>start);
const fields=['candidateNotifyEmail','candidateNotifyPush','candidateNotifyInApp'];
function mount(row){
 const nodes={},actions={},calls=[];
 const el=id=>nodes[id]??={};
 const ctx={URLSearchParams,el,tr:x=>x,account:{user:{id:'candidate'}},currentUser:{id:'candidate'},sessionGeneration:1,canApplyAsCandidate:()=>true,handle:(id,f)=>actions[id]=f,
 api:async(path,method='GET',body,mode)=>{
  const url=new URL(path,'http://localhost');
  calls.push(method);
  assert.equal(url.pathname,'/rest/v1/notification_preferences');
  assert.equal(url.searchParams.get('user_id'),'eq.candidate');
  if(method==='PATCH'){
   assert.equal(mode,'return=representation');
   for(const key of ['email_enabled','push_enabled','in_app_enabled']){
    if(url.searchParams.get(key)!=='eq.'+row[key])return [];
   }
   Object.assign(row,body);
  }
  return [{...row}];
 }};
 runInNewContext(html.slice(start,end),ctx);
 return {ctx,el,calls,load:actions.candidateNotificationPrefsLoad,save:actions.candidateNotificationPrefsSave};
}
const seed=()=>({user_id:'candidate',email_enabled:true,push_enabled:true,in_app_enabled:true});
test('all opt-outs survive a fresh host and leave live alerts disabled',async()=>{
 const row=seed(),a=mount(row);
 assert.equal(await a.load(),true);
 for(const id of fields)a.el(id).checked=false;
 assert.equal(await a.save(),true);
 const b=mount(row);
 assert.equal(await b.load(),true);
 assert.ok(fields.every(id=>b.el(id).checked===false));
 assert.deepEqual(a.calls,['GET','PATCH']);
 assert.deepEqual(b.calls,['GET']);
 assert.ok(html.includes('const candidateCloudAlertsReleased=false;'));
});
test('concurrent opt-out cannot be overwritten by a stale form',async()=>{
 const row=seed(),a=mount(row);
 await a.load();row.email_enabled=false;
 assert.equal(await a.save(),false);
 assert.equal(row.email_enabled,false);
 assert.equal(a.el('candidateNotificationPreferences').disabled,true);
});
test('owner mismatch, role loss and expired form fail closed',async()=>{
 const a=mount({...seed(),user_id:'other'});
 assert.equal(await a.load(),false);
 const b=mount(seed());await b.load();b.ctx.sessionGeneration++;
 assert.equal(await b.save(),false);b.ctx.canApplyAsCandidate=()=>false;
 assert.equal(await b.load(),false);assert.deepEqual(b.calls,['GET']);
});

test('duplicate save and load cannot invalidate pending authoritative confirmation',async()=>{
 const row=seed(),a=mount(row);
 assert.equal(await a.load(),true);
 for(const id of fields)a.el(id).checked=false;
 const real=a.ctx.api;let release,started;
 const gate=new Promise(resolve=>{release=resolve;});
 const waiting=new Promise(resolve=>{started=resolve;});
 a.ctx.api=async(...args)=>{if(args[1]==='PATCH'){started();await gate;}return real(...args);};
 const pending=a.save();await waiting;
 assert.equal(await a.save(),false);
 assert.equal(await a.load(),false);
 assert.equal(a.el('candidateNotificationPreferences').disabled,true);
 release();
 assert.equal(await pending,true);
 assert.equal(a.el('candidateNotificationPreferences').disabled,false);
 assert.ok(fields.every(id=>a.el(id).checked===false));
 assert.deepEqual(a.calls,['GET','PATCH']);
 assert.equal(await a.load(),true);
 assert.equal(row.in_app_enabled,false);
});

test('unchanged preferences are verified without an unnecessary mutation',async()=>{
 const row=seed(),a=mount(row);assert.equal(await a.load(),true);
 assert.equal(await a.save(),true);assert.deepEqual(a.calls,['GET','GET']);
 assert.match(a.el('candidateNotificationPreferenceStatus').textContent,/already up to date/);
 row.push_enabled=false;
 assert.equal(await a.save(),false);assert.deepEqual(a.calls,['GET','GET','GET']);
 assert.equal(a.el('candidateNotificationPreferences').disabled,true);
 assert.equal(row.push_enabled,false);assert.equal(await a.load(),true);
 assert.equal(a.el('candidateNotifyPush').checked,false);
});
