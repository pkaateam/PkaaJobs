import assert from 'node:assert/strict';
import {createBusinessAdminController} from '../client/proposals/business-admin-controller.mjs';
const owner='00000000-0000-0000-0000-000000000001',other='00000000-0000-0000-0000-000000000002';
let session={owner,generation:1,verifiedAdmin:true},calls=[],downloads=[],views=new Map(),pending=[];
const page={records:[{requestId:'fixture'}],nextCursor:{id:'fixture'},paymentActionsEnabled:false};
const config={getSession:()=>session,render:(kind,value)=>views.set(kind,value),download:(name,content)=>downloads.push({name,content}),request:(kind,filter,signal)=>{calls.push({kind,filter,signal});return new Promise((resolve,reject)=>pending.push({resolve,reject}));}};
const disabled=createBusinessAdminController(config);assert.equal(await disabled.load('services'),false);assert.equal(calls.length,0);
const controller=createBusinessAdminController({...config,enabled:true});
const filter={status:'quote_review',limit:10};
let first=controller.load('services',filter);assert.equal(views.get('services').status,'loading');pending.shift().resolve(page);assert.equal(await first,true);assert.equal(views.get('services').status,'ready');
filter.status='cancelled';let next=controller.next('services');assert.deepEqual(calls.at(-1).filter,{status:'quote_review',limit:10,cursor:page.nextCursor});pending.shift().resolve({...page,records:[],nextCursor:null});assert.equal(await next,true);assert.equal(views.get('services').status,'empty');assert.equal(await controller.next('services'),false);
let old=controller.load('audit',{decision:'investigate'}),latest=controller.load('audit',{decision:'acknowledged'});assert.equal(calls.at(-2).signal.aborted,true);const stale=pending.shift(),fresh=pending.shift();fresh.resolve(page);assert.equal(await latest,true);stale.resolve({...page,records:[{requestId:'stale'}]});assert.equal(await old,false);assert.equal(views.get('audit').records[0].requestId,'fixture');
let fail=controller.load('overview');pending.shift().reject(Error('private'));assert.equal(await fail,false);assert.equal(views.get('overview').status,'error');
let exportRequest=controller.load('export');pending.shift().resolve({filename:'pkaajobs-business-review.csv',content:'fixture'});assert.equal(await exportRequest,true);assert.deepEqual(downloads,[{name:'pkaajobs-business-review.csv',content:'fixture'}]);
exportRequest=controller.load('export');session={owner:other,generation:2,verifiedAdmin:true};pending.shift().resolve({filename:'pkaajobs-business-review.csv',content:'stale'});assert.equal(await exportRequest,false);assert.equal(downloads.length,1);assert.equal(views.get('audit').status,'idle');
let interrupted=controller.load('services');controller.reset();assert.equal(calls.at(-1).signal.aborted,true);pending.shift().resolve(page);assert.equal(await interrupted,false);assert.equal(views.get('services').status,'idle');
session={...session,verifiedAdmin:false};const before=calls.length;assert.equal(await controller.load('audit'),false);assert.equal(calls.length,before);
console.log('PASS business review controller pagination, loading and error states, stale responses, session resets and export guard');


import {mountBusinessAdminView} from '../client/proposals/business-admin-view.mjs';
class FixtureNode{
 constructor(tag='div'){this.tag=tag;this.children=[];this.textContent='';this.disabled=false;this.value='';this.listeners=new Map();}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;}
 setAttribute(){}
 addEventListener(name,fn){this.listeners.set(name,fn);}
 removeEventListener(name){this.listeners.delete(name);}
 click(){if(!this.disabled)this.listeners.get('click')?.();}
 get content(){return [this.textContent,...this.children.map(n=>n.content)].join(' ');}
}
const nodes=new Map(),doc={getElementById:id=>{if(!nodes.has(id))nodes.set(id,new FixtureNode());return nodes.get(id);},createElement:tag=>new FixtureNode(tag)};
let locale='en',viewSession={owner,generation:10,verifiedAdmin:true};
const view=mountBusinessAdminView({enabled:true,document:doc,getSession:()=>viewSession,getLocale:()=>locale,saveFile:()=>{},request:async()=>({paymentActionsEnabled:false,financial:{currencies:[{currency:'USD',statuses:{paid:{count:1,recordedAmount:'5.00'}}}]},reviewWorkload:{matchedRecords:1,recordsWithDiscrepancies:2,unmatchedStatementRows:3},privateNote:'PRIVATE'})});
doc.getElementById('adminBusinessReportLoad').click();await Promise.resolve();await Promise.resolve();
const overviewNode=doc.getElementById('adminBusinessOverviewRecords');
assert.ok(overviewNode.content.includes('Matched records'));assert.ok(overviewNode.content.includes('Records requiring review'));assert.ok(overviewNode.content.includes('Unmatched statement rows'));assert.ok(!overviewNode.content.includes('PRIVATE'));
locale='km';view.sync();assert.ok(overviewNode.content.includes('កំណត់ត្រាត្រូវគ្នា'));
locale='zh';view.sync();assert.ok(overviewNode.content.includes('匹配记录'));assert.ok(overviewNode.content.includes('记录为已支付'));
viewSession={...viewSession,generation:11};view.sync();assert.equal(overviewNode.children.length,0);
viewSession={...viewSession,verifiedAdmin:false};view.sync();assert.equal(doc.getElementById('adminBusinessReportLoad').disabled,true);
view.destroy();
console.log('PASS localized dashboard workload, currency presentation, private field exclusion and identity cleanup');
