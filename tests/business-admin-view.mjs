import assert from 'node:assert/strict';
import {mountBusinessAdminView} from '../client/proposals/business-admin-view.mjs';
class Element {
 constructor(tag='div'){this.tag=tag;this.value='';this.disabled=true;this.children=[];this.events=new Map();this.textContent='';this.attrs={};}
 replaceChildren(){this.children=[];}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 click(){if(!this.disabled)this.events.get('click')?.();}
}
const ids=['CancellationControls','CancellationCompany','CancellationRequest','CancellationLoad','CancellationNext','CancellationRecords','ServiceControls','AuditControls','ExportControls','Company','ServiceStatus','Payment','Decision','ServiceLoad','ServiceNext','ServiceRecords','AuditLoad','AuditNext','AuditRecords','ReportLoad','OverviewRecords','ReportExport','ExportStatus'].map(x=>'adminBusiness'+x);
const nodes=new Map(ids.map(id=>[id,new Element()]));
const document={getElementById:id=>nodes.get(id),createElement:tag=>new Element(tag)};
const el=id=>nodes.get('adminBusiness'+id);
const owner='00000000-0000-0000-0000-000000000001';
let session={owner,generation:1,verifiedAdmin:true},locale='en',pending=[],calls=[],downloads=[];
const options={document,getSession:()=>session,getLocale:()=>locale,request:(kind,filter,signal)=>{calls.push({kind,filter,signal});return new Promise(resolve=>pending.push(resolve));},saveFile:(filename,content)=>downloads.push({filename,content})};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
let view=mountBusinessAdminView(options);assert.equal(el('ServiceLoad').disabled,true);el('ServiceLoad').click();assert.equal(calls.length,0);view.destroy();
view=mountBusinessAdminView({...options,enabled:true});
assert.equal(el('ServiceLoad').disabled,false);assert.equal(el('ServiceNext').disabled,true);
el('Company').value=owner;el('ServiceStatus').value='quote_review';el('ServiceLoad').click();
assert.equal(el('ServiceLoad').disabled,true);assert.deepEqual(calls.at(-1).filter,{companyId:owner,status:'quote_review'});
const cursor={id:owner,created_at:'2026-12-03T11:00:00.000000Z'};
pending.shift()({records:[{requestId:'<img onerror=alert(1)>',companyId:owner,private:'secret'}],nextCursor:cursor,paymentActionsEnabled:false});await tick();
assert.equal(el('ServiceNext').disabled,false);assert.equal(el('ServiceRecords').children[1].tag,'dl');assert.equal(el('ServiceRecords').children[1].children[1].textContent,'<img onerror=alert(1)>');assert.ok(!JSON.stringify(el('ServiceRecords')).includes('secret'));
el('ServiceNext').click();assert.deepEqual(calls.at(-1).filter,{companyId:owner,status:'quote_review',cursor});pending.shift()({records:[],nextCursor:null,paymentActionsEnabled:false});await tick();
locale='km';view.sync();assert.match(el('ServiceRecords').children[0].textContent,/មិនមាន/);
el('ReportExport').click();session={...session,generation:2};view.sync();pending.shift()({filename:'pkaajobs-business-review.csv',content:'stale'});await tick();assert.equal(downloads.length,0);assert.equal(el('Company').value,'');assert.equal(el('ServiceRecords').children.length,0);
el('ReportExport').click();pending.shift()({filename:'pkaajobs-business-review.csv',content:'fixture'});await tick();assert.equal(downloads.length,1);
session={...session,verifiedAdmin:false};view.sync();assert.equal(el('ReportExport').disabled,true);assert.equal(el('ExportStatus').children.length,0);
view.destroy();assert.equal(el('ServiceLoad').events.size,0);
console.log('PASS business admin DOM binding, text-only rendering, filters, paging, locale update and session cleanup');


import {startBusinessAdmin} from '../client/proposals/business-admin-bootstrap.mjs';
import {createBusinessAdministrationRouter} from '../server/proposals/business-administration-router.mjs';
const fixtureOrigin='https://fixture.example.invalid',fixtureToken='synthetic.fixture.token',clock=Date.parse('2026-12-03T12:00:00Z');
const fixtureId=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
let databaseAdmin=true,queries=[],network=[],saved=[];
const router=createBusinessAdministrationRouter({enabled:true,origin:fixtureOrigin,features:{services:true,history:true,overview:true,cancellations:true},now:()=>clock,
 verifyCredential:async token=>{assert.equal(token,fixtureToken);return {sub:owner,session_id:fixtureId(99),role:'authenticated',is_anonymous:false,exp:clock/1000+60};},
 connect:async()=>({query:async(sql,params=[])=>{
  queries.push({sql,params});
  if(['begin','commit','rollback'].includes(sql))return {command:sql.toUpperCase()};
  if(sql.startsWith('select pg_try_advisory_lock'))return {rows:[{acquired:true}]};
  if(sql.startsWith('select pg_advisory_unlock'))return {rows:[{released:true}]};
  if(sql.startsWith('select set_config'))return {rows:[{}]};
  if(sql.startsWith('select auth.uid()'))return {rows:[{actor:owner,active:true,administrator:databaseAdmin}]};
 if(sql==='select id from auth.users where id=$1::uuid for update'){assert.deepEqual(params,[owner]);return {rows:[{id:owner}]};}
 if(sql==='select id from auth.sessions where id=$1::uuid and user_id=$2::uuid for share'){assert.deepEqual(params,[fixtureId(99),owner]);return {rows:[{id:fixtureId(99)}]};}
  if(sql.startsWith('select private.consume_account_access_rate_limit'))return {rows:[{allowed:true}]};
  if(sql.startsWith('select r.id,r.company_id'))return {rows:[{id:fixtureId(3),company_id:owner,plan_id:'free-employer',price_revision:null,status:'quote_review',created_at:'2026-12-03T11:00:00.000000Z',amount:null,currency:null,private:'PRIVATE-SERVICE'}]};
  if(sql.startsWith('select e.event_id'))return {rows:[{event_id:fixtureId(6),request_id:fixtureId(7),company_id:owner,plan_id:'free-employer',status:'cancelled',created_at:'2026-12-03T11:00:00.000000Z',reason:'PRIVATE-CANCEL'}]};
  if(sql.startsWith('select request_id'))return {rows:[{request_id:fixtureId(4),payment_id:fixtureId(5),decision:'investigate',disposition:'missing_statement',created_at:'2026-12-03T11:00:00.000000Z',private:'PRIVATE-AUDIT'}]};
  throw Error('Unexpected fixture SQL');
 },release:async()=>{}}),
 loadReviewScope:async()=>({complete:true,records:[{id:fixtureId(5),provider:'fixture',reference:'PRIVATE-REF',currency:'USD',amount:'5.00',status:'paid'}],statements:[]})
});
session={owner,generation:3,verifiedAdmin:true,accessToken:fixtureToken};locale='en';
const bootstrapOptions={origin:fixtureOrigin,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,saveFile:(filename,content)=>saved.push({filename,content}),fetchImpl:async(url,opts)=>{
 const headers=new Headers(opts.headers);headers.set('origin',fixtureOrigin);
 network.push({path:new URL(url).pathname,method:opts.method});return router(new Request(url,{...opts,headers}));
}};
assert.equal(startBusinessAdmin(bootstrapOptions).sync(),false);assert.equal(network.length,0);
const composed=startBusinessAdmin({...bootstrapOptions,enabled:true});
const settle=async()=>{for(let i=0;i<8;i++)await tick();};
el('Company').value=owner;el('ServiceStatus').value='quote_review';el('ServiceLoad').click();await settle();
assert.equal(el('ServiceRecords').children[1]?.tag,'dl');assert.ok(JSON.stringify(el('ServiceRecords')).includes(fixtureId(3)));assert.ok(!JSON.stringify(el('ServiceRecords')).includes('PRIVATE'));
el('Payment').value=fixtureId(5);el('Decision').value='investigate';el('AuditLoad').click();await settle();
assert.ok(JSON.stringify(el('AuditRecords')).includes('missing_statement'));assert.ok(!JSON.stringify(el('AuditRecords')).includes('PRIVATE'));
el('ReportLoad').click();await settle();
assert.ok(JSON.stringify(el('OverviewRecords')).includes('5.00'));assert.ok(JSON.stringify(el('OverviewRecords')).includes('Records requiring review'));
el('ReportExport').click();await settle();assert.equal(saved.length,1);assert.equal(saved[0].filename,'pkaajobs-business-review.csv');assert.ok(saved[0].content.includes('review_workload,,recordsWithDiscrepancies,1,'));assert.ok(!saved[0].content.includes('PRIVATE'));
el('CancellationCompany').value=owner;el('CancellationRequest').value=fixtureId(7);el('CancellationLoad').click();await settle();
assert.ok(JSON.stringify(el('CancellationRecords')).includes(fixtureId(6)));assert.ok(!JSON.stringify(el('CancellationRecords')).includes('PRIVATE-CANCEL'));assert.equal(el('CancellationNext').disabled,true);
assert.deepEqual(network.map(n=>n.path),['/business-admin/service-requests','/business-admin/financial-audit','/business-review','/business-review/export','/business-admin/service-cancellations']);assert.ok(network.every(n=>n.method==='POST'));
databaseAdmin=false;el('ReportExport').click();await settle();assert.equal(saved.length,1);assert.match(el('ExportStatus').children[0].textContent,/Unable to load/);
session={...session,verifiedAdmin:false,generation:4};composed.sync();assert.equal(el('ReportExport').disabled,true);assert.equal(el('OverviewRecords').children.length,0);assert.equal(el('ServiceRecords').children.length,0);assert.equal(el('AuditRecords').children.length,0);assert.equal(el('CancellationRecords').children.length,0);assert.equal(el('CancellationCompany').value,'');composed.destroy();
console.log('PASS composed business dashboard: bootstrap, client, router, mock database reads, review CSV, server denial and logout cleanup');
