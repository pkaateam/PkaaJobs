import assert from 'node:assert/strict';
import {mountEmployerServiceView} from '../client/proposals/employer-service-view.mjs';
class Element{
 constructor(tag='div'){this.tag=tag;this.value='';this.textContent='';this.disabled=true;this.children=[];this.events=new Map();}
 get options(){return this.children;}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 fire(k){if(!this.disabled)return this.events.get(k)?.();}
}
const ids=['Controls','Company','Plan','Request','Status'],nodes=new Map(ids.map(id=>['employerCommercial'+id,new Element()]));
const el=id=>nodes.get('employerCommercial'+id),document={getElementById:id=>nodes.get(id),createElement:tag=>new Element(tag)};
for(const id of ['free-employer','featured-single','featured-weekly','sponsorship-monthly']){const opt=new Element('option');opt.value=id;el('Plan').append(opt);}
el('Plan').value='free-employer';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),owner=id(1),company=id(2),token='synthetic.fixture.token';
const initial={owner,generation:1,verifiedEmployer:true,accessToken:token,companies:[{id:company,owner_id:owner,verification_status:'verified',name:'<b>Company</b>'},{id:id(3),owner_id:id(4),verification_status:'verified'},{id:id(5),owner_id:owner,verification_status:'pending'}]};
const free={id:'free-employer',status:'baseline',price:{amount:'0.00',currency:'USD',revision:null},checkoutEnabled:false,automaticActivation:false};
let session=initial,locale='en',calls=[],mode='normal',pending;
const config={document,origin:'https://fixture.example.invalid',getSession:()=>session,getLocale:()=>locale,getCatalog:()=>[free],ensureSession:async()=>{},newId:()=>id(10),fetchImpl:async(url,options)=>{calls.push({url,options});const body=JSON.parse(options.body);if(mode==='pending')await new Promise(r=>pending=r);return new Response(JSON.stringify({status:'recorded',...body,price:free.price,reviewStatus:'quote_review',paymentCollected:false,entitlementGranted:false}),{status:201,headers:{'content-type':'application/json'}});}};
let view=mountEmployerServiceView(config);assert.equal(el('Request').disabled,true);assert.equal(el('Company').disabled,true);view.destroy();
view=mountEmployerServiceView({...config,enabled:true});assert.equal(el('Company').children.length,2);assert.equal(el('Company').children[1].textContent,'<b>Company</b>');assert.equal(el('Request').disabled,true);
assert.equal(el('Plan').options.find(o=>o.value==='featured-weekly').disabled,true);
el('Company').value=company;el('Company').fire('change');assert.equal(el('Request').disabled,false);
await el('Request').fire('click');assert.equal(calls.length,1);assert.equal(el('Request').disabled,true);assert.match(el('Status').children[0].textContent,/recorded for review/);
locale='km';view.sync();assert.match(el('Status').children[0].textContent,/បានកត់ត្រា/);
session={...initial,generation:2};view.sync();assert.equal(el('Company').value,'');assert.equal(el('Request').disabled,true);
el('Company').value=company;el('Company').fire('change');mode='pending';const task=el('Request').fire('click');await new Promise(r=>setImmediate(r));session={...initial,verifiedEmployer:false,generation:3};view.sync();pending();await task;assert.equal(el('Status').children.length,0);assert.equal(el('Request').disabled,true);assert.equal(calls.at(-1).options.signal.aborted,true);
view.destroy();assert.equal(el('Request').events.size,0);
console.log('PASS employer service DOM binding, verified company selection, unavailable plan gating, localization and logout');


// History is tied to the selected verified company and original request ID.
for(const suffix of ['Controls','Filter','Load','Next','Recover','Records'])nodes.set('employerHistory'+suffix,new Element());
const h=suffix=>nodes.get('employerHistory'+suffix);
session={...initial,generation:4};locale='en';let originalRequest,historyCalls=[],historyMode='empty';
const historyConfig={...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);historyCalls.push({url,body,signal:options.signal});
 if(url.endsWith('/service-requests')){originalRequest=body.requestId;throw Error('Unconfirmed response');}
 const row={requestId:originalRequest,companyId:company,planId:'free-employer',priceRevision:null,amount:null,currency:null,status:'quote_review',createdAt:'2026-12-03T11:00:00.000001Z'};
 if(historyMode==='pending')await new Promise(resolve=>pending=resolve);
 return new Response(JSON.stringify({status:'ok',records:historyMode==='empty'?[]:[row],nextCursor:null,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
}};
view=mountEmployerServiceView(historyConfig);
assert.equal(h('Load').disabled,true);
el('Company').value=company;el('Company').fire('change');
assert.equal(h('Load').disabled,false);assert.equal(h('Recover').disabled,true);
await el('Request').fire('click');assert.equal(h('Recover').disabled,false);
await h('Recover').fire('click');assert.equal(historyCalls.at(-1).body.requestId,originalRequest);assert.match(h('Records').children[0].textContent,/Outcome remains unconfirmed/);
historyMode='recorded';await h('Recover').fire('click');assert.equal(h('Recover').disabled,true);assert.match(el('Status').children[0].textContent,/recorded for review/);assert.ok(h('Records').children[1].textContent.includes(originalRequest));
h('Filter').value='quote_review';h('Filter').fire('change');await h('Load').fire('click');assert.equal(historyCalls.at(-1).body.status,'quote_review');assert.equal(h('Next').disabled,true);
historyMode='pending';const pendingHistory=h('Load').fire('click');await new Promise(r=>setImmediate(r));view.destroy();pending();await pendingHistory;assert.equal(historyCalls.at(-1).signal.aborted,true);assert.equal(h('Records').children.length,0);assert.equal(h('Load').events.size,0);
console.log('PASS quotation history view, exact uncertain-request recovery, status filter and destruction cleanup');


// Cancellation controls require a recorded pending request and explicit consent.
for(const suffix of ['Controls','Request','Reason','Confirm','Submit','Status'])nodes.set('employerCancellation'+suffix,new Element());
const cc=suffix=>nodes.get('employerCancellation'+suffix);
session={...initial,generation:5};let cancellationCalls=[],recordStatus='quote_review';
const recordedId=id(40);
view=mountEmployerServiceView({...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);cancellationCalls.push({url,body});
 if(url.endsWith('/service-history'))return new Response(JSON.stringify({status:'ok',records:[{requestId:recordedId,companyId:company,planId:'free-employer',priceRevision:null,amount:null,currency:null,status:recordStatus,createdAt:'2026-12-03T11:00:00.000001Z'}],nextCursor:null,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
 recordStatus='cancelled';
 return new Response(JSON.stringify({status:'cancelled',companyId:body.companyId,requestId:body.requestId,eventId:body.eventId,createdAt:'2026-12-03T11:00:00.000001Z',paymentChanged:false,entitlementGranted:false}),{status:200,headers:{'content-type':'application/json'}});
}});
assert.equal(cc('Submit').disabled,true);
el('Company').value=company;el('Company').fire('change');await h('Load').fire('click');
cc('Request').value=recordedId;cc('Request').fire('change');assert.equal(cc('Submit').disabled,true);
cc('Reason').value='No longer required';cc('Reason').fire('input');assert.equal(cc('Submit').disabled,true);
cc('Confirm').checked=true;cc('Confirm').fire('change');assert.equal(cc('Submit').disabled,false);
await cc('Submit').fire('click');assert.equal(cancellationCalls.filter(c=>c.url.endsWith('/service-cancellations')).length,1);
assert.equal(cancellationCalls.at(-1).body.requestId,recordedId);assert.equal(cc('Submit').disabled,true);assert.equal(cc('Reason').value,'');assert.match(cc('Status').children[0].textContent,/Request cancelled/);
view.destroy();assert.equal(cc('Submit').events.size,0);assert.equal(cc('Status').children.length,0);
console.log('PASS cancellation interface explicit confirmation, exact history refresh and cleanup');


// A lost write response is reconciled by a single exact read, never a second write.
for(const suffix of ['Controls','Request','Reason','Confirm','Submit','Status'])nodes.set('employerCancellation'+suffix,new Element());
const c=suffix=>nodes.get('employerCancellation'+suffix);
const requestId=id(20),eventId=id(21),createdAt='2026-12-03T11:00:00.000001Z';
let cancelCalls=[],serverCancelled=false,cancelMode='lost',readFails=false;
const cancellationConfig={...config,enabled:true,newId:()=>eventId,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);cancelCalls.push({url,body});
 if(url.endsWith('/service-cancellations')){
  if(cancelMode!=='not-recorded'&&cancelMode!=='delayed')serverCancelled=true;
  if(cancelMode==='lost'||cancelMode==='not-recorded'||cancelMode==='delayed')throw Error('Response lost');
  return new Response(JSON.stringify({status:'cancelled',companyId:company,requestId,eventId,createdAt,paymentChanged:false,entitlementGranted:false}),{status:200,headers:{'content-type':'application/json'}});
 }
 assert.ok(url.endsWith('/service-history'));
 if(readFails)throw Error('History temporarily unavailable');
 const row={requestId,companyId:company,planId:'free-employer',priceRevision:null,amount:null,currency:null,status:serverCancelled?'cancelled':'quote_review',createdAt};
 return new Response(JSON.stringify({status:'ok',records:[row],nextCursor:null,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
}};
for(const outcome of ['lost','not-recorded','success']){
 session={...initial,generation:session.generation+1};locale='en';cancelCalls=[];serverCancelled=false;cancelMode=outcome;
 view=mountEmployerServiceView(cancellationConfig);
 el('Company').value=company;el('Company').fire('change');
 await h('Load').fire('click');
 c('Request').value=requestId;c('Request').fire('change');
 assert.equal(c('Submit').disabled,true);
 c('Reason').value='Changed recruitment requirements';c('Reason').fire('input');
 assert.equal(c('Submit').disabled,true);
 c('Confirm').checked=true;c('Confirm').fire('change');
 assert.equal(c('Submit').disabled,false);
 await c('Submit').fire('click');
 assert.equal(cancelCalls.filter(x=>x.url.endsWith('/service-cancellations')).length,1);
 assert.deepEqual(cancelCalls.at(-1).body,{companyId:company,requestId,status:null,cursor:null,limit:1});
 assert.equal(c('Submit').disabled,true);assert.equal(c('Confirm').checked,false);assert.equal(c('Reason').value,'');
 assert.match(c('Status').children[0].textContent,outcome==='not-recorded'?/Cancellation unconfirmed/:/Request cancelled/);
 await c('Submit').fire('click');
 assert.equal(cancelCalls.filter(x=>x.url.endsWith('/service-cancellations')).length,1);
 view.destroy();assert.equal(c('Submit').events.size,0);
}
console.log('PASS employer cancellation confirmation, exact read-only recovery and duplicate-write prevention');


// A later positive read can reconcile a delayed cancellation without retrying its write.
session={...initial,generation:session.generation+1};locale='en';cancelCalls=[];serverCancelled=false;cancelMode='delayed';readFails=false;
view=mountEmployerServiceView(cancellationConfig);
el('Company').value=company;el('Company').fire('change');await h('Load').fire('click');
c('Request').value=requestId;c('Request').fire('change');
c('Reason').value='Changed recruitment requirements';c('Reason').fire('input');
c('Confirm').checked=true;c('Confirm').fire('change');
await c('Submit').fire('click');
assert.equal(h('Recover').disabled,false);assert.match(c('Status').children[0].textContent,/Cancellation unconfirmed/);
readFails=true;await h('Recover').fire('click');assert.equal(h('Recover').disabled,false);
assert.equal(c('Request').value,requestId);assert.equal(c('Submit').disabled,true);
assert.match(c('Status').children[0].textContent,/Cancellation unconfirmed/);
readFails=false;serverCancelled=true;await h('Recover').fire('click');
assert.deepEqual(cancelCalls.at(-1).body,{companyId:company,requestId,status:null,cursor:null,limit:1});
assert.equal(h('Recover').disabled,true);assert.equal(c('Submit').disabled,true);
assert.match(c('Status').children[0].textContent,/Request cancelled/);
assert.equal(cancelCalls.filter(x=>x.url.endsWith('/service-cancellations')).length,1);
view.destroy();
console.log('PASS delayed cancellation reconciliation after read failure without repeating write');


// A changed catalog must be displayed before the employer can submit that quote.
session={...initial,generation:session.generation+1};locale='en';
let quoted={id:'featured-single',status:'quote_review',price:{amount:'10.00',currency:'USD',revision:'price-v1'},checkoutEnabled:false,automaticActivation:false};
let quoteWrites=[];
view=mountEmployerServiceView({...config,enabled:true,getCatalog:()=>[free,quoted],fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);quoteWrites.push(body);
 return new Response(JSON.stringify({status:'recorded',...body,price:quoted.price,reviewStatus:'quote_review',paymentCollected:false,entitlementGranted:false}),{status:201,headers:{'content-type':'application/json'}});
}});
el('Company').value=company;el('Company').fire('change');el('Plan').value='featured-single';el('Plan').fire('change');
assert.match(el('Status').children[1].textContent,/10\.00 USD/);
quoted={...quoted,price:{amount:'12.00',currency:'USD',revision:'price-v2'}};
await el('Request').fire('click');assert.equal(quoteWrites.length,0);
assert.match(el('Status').children[1].textContent,/12\.00 USD/);
assert.match(el('Status').children[0].textContent,/Refresh verified company/);
await el('Request').fire('click');assert.equal(quoteWrites.length,1);
assert.equal(quoteWrites[0].expectedRevision,'price-v2');
assert.match(el('Status').children[0].textContent,/recorded for review/);
view.destroy();
console.log('PASS changed quotation price requires fresh display and separate submission');


// Remote catalog default: company-scoped display, refresh, failure and logout.
nodes.set('employerCommercialRefresh',new Element());
const secondCompany=id(70);
session={...initial,generation:70,companies:[...initial.companies,{id:secondCompany,owner_id:owner,verification_status:'verified'}]};
let remoteMode='normal',remoteCalls=[];
const remoteConfig={...config,enabled:true,getCatalog:undefined,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);remoteCalls.push({url,body,signal:options.signal});
 assert.ok(url.endsWith('/service-catalog'));
 if(remoteMode==='pending')await new Promise(resolve=>pending=resolve);
 if(remoteMode==='fail')throw Error('Network unavailable');
 const plans=[
 {...free,kind:'free'},
 {id:'featured-single',kind:'paid',status:'unavailable',price:null},
 {id:'featured-weekly',kind:'paid',status:'quote_review',price:{amount:body.companyId===secondCompany?'24.00':'12.00',currency:'USD',revision:'fixture-v1'}},
 {id:'sponsorship-monthly',kind:'paid',status:'unavailable',price:null}
 ].map(p=>({...p,checkoutEnabled:false,automaticActivation:false}));
 return new Response(JSON.stringify({status:'ok',companyId:body.companyId,plans,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
}};
view=mountEmployerServiceView(remoteConfig);
assert.equal(el('Request').disabled,true);assert.equal(el('Refresh').disabled,true);
el('Company').value=company;await el('Company').fire('change');
el('Plan').value='featured-weekly';el('Plan').fire('change');
assert.match(el('Status').children[1].textContent,/12\.00 USD/);
assert.equal(el('Request').disabled,false);
el('Company').value=secondCompany;await el('Company').fire('change');
assert.match(el('Status').children[1].textContent,/24\.00 USD/);
assert.equal(remoteCalls.at(-1).body.companyId,secondCompany);
remoteMode='fail';await el('Refresh').fire('click');
assert.equal(el('Request').disabled,true);assert.equal(el('Status').children.length,1);
assert.match(el('Status').children[0].textContent,/Catalog unavailable/);
remoteMode='normal';await el('Refresh').fire('click');assert.equal(el('Request').disabled,false);
remoteMode='pending';const remoteTask=el('Refresh').fire('click');await new Promise(r=>setImmediate(r));
assert.equal(el('Request').disabled,true);assert.equal(h('Load').disabled,true);
session={...initial,generation:71,verifiedEmployer:false};view.sync();pending();await remoteTask;
assert.equal(remoteCalls.at(-1).signal.aborted,true);assert.equal(el('Status').children.length,0);
assert.equal(el('Request').disabled,true);view.destroy();assert.equal(el('Refresh').events.size,0);
console.log('PASS remote catalog workspace company scope, refresh, failure, concurrency and logout');

for(const suffix of ['Controls','Request','Load','Status'])nodes.set('employerSubscription'+suffix,new Element());
const sub=suffix=>nodes.get('employerSubscription'+suffix);
session={...initial,generation:80};locale='en';let subMode='normal',subCalls=[];
const recurringId=id(81);
view=mountEmployerServiceView({...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);subCalls.push({url,body,signal:options.signal});
 if(url.endsWith('/service-history'))return new Response(JSON.stringify({status:'ok',records:[{requestId:recurringId,companyId:company,planId:'featured-weekly',priceRevision:'v1',amount:'12.50',currency:'USD',status:'quote_review',createdAt:'2026-12-03T11:00:00.000001Z'}],nextCursor:null,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
 assert.ok(url.endsWith('/subscription-readiness'));assert.deepEqual(body,{companyId:company,requestId:recurringId});
 if(subMode==='pending')await new Promise(resolve=>pending=resolve);
 if(subMode==='fail')throw Error('Unavailable');
 return new Response(JSON.stringify({status:'ok',review:{...body,planId:'featured-weekly',quotedPrice:{revision:subMode==='wrongRevision'?'v2':'v1',amount:subMode==='mismatch'?'99.00':'12.50',currency:subMode==='wrongCurrency'?'KHR':'USD'},readiness:'manual_review_required',eligibleForManualReview:true,subscriptionCreated:false,entitlementGranted:false,paymentCollected:false,autoRenewalEnabled:false,activationEnabled:false,startsAt:null,expiresAt:null}}),{status:200,headers:{'content-type':'application/json'}});
}});
assert.equal(sub('Load').disabled,true);el('Company').value=company;el('Company').fire('change');await h('Load').fire('click');assert.equal(sub('Load').disabled,true);
sub('Request').value=recurringId;sub('Request').fire('change');assert.equal(sub('Load').disabled,false);
await sub('Load').fire('click');assert.match(sub('Status').children[0].textContent,/Manual review required/);assert.match(sub('Status').children[1].textContent,/12.50 USD/);
locale='zh';view.sync();assert.match(sub('Status').children[0].textContent,/需要人工审核/);
locale='en';
for(const invalid of ['mismatch','wrongRevision','wrongCurrency']){
 subMode=invalid;await sub('Load').fire('click');
 assert.match(sub('Status').children[0].textContent,/unavailable/);assert.equal(sub('Status').children.length,1);
 assert.equal(sub('Load').disabled,false);
}
subMode='normal';await sub('Load').fire('click');assert.match(sub('Status').children[1].textContent,/12.50 USD/);
subMode='fail';await sub('Load').fire('click');assert.match(sub('Status').children[0].textContent,/unavailable/);assert.equal(sub('Status').children.length,1);
subMode='pending';const subTask=sub('Load').fire('click');await new Promise(r=>setImmediate(r));assert.equal(h('Load').disabled,true);
session={...initial,generation:81,verifiedEmployer:false};view.sync();pending();await subTask;assert.equal(subCalls.at(-1).signal.aborted,true);assert.equal(sub('Status').children.length,0);assert.equal(sub('Load').disabled,true);
view.destroy();assert.equal(sub('Load').events.size,0);
console.log('PASS subscription readiness workspace, localization, read-only errors and logout cleanup');

for(const suffix of ['Controls','Request','Target','Load','Status'])nodes.set('employerEntitlement'+suffix,new Element());
const ent=suffix=>nodes.get('employerEntitlement'+suffix);
session={...initial,generation:90};locale='en';let entMode='normal',entCalls=[];
const paidJob=id(92),paidAd=id(93),targetJob=id(94),targetAd=id(95);
const entRows=[{requestId:paidAd,companyId:company,planId:'sponsorship-monthly',priceRevision:'v2',amount:'25.00',currency:'USD',status:'quote_review',createdAt:'2026-12-05T01:00:00.000002Z'},{requestId:paidJob,companyId:company,planId:'featured-weekly',priceRevision:'v1',amount:'12.50',currency:'USD',status:'quote_review',createdAt:'2026-12-05T01:00:00.000001Z'},{requestId:id(91),companyId:company,planId:'free-employer',priceRevision:null,amount:null,currency:null,status:'quote_review',createdAt:'2026-12-05T01:00:00.000000Z'}];
view=mountEmployerServiceView({...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);entCalls.push({url,body,signal:options.signal});
 if(url.endsWith('/service-history'))return new Response(JSON.stringify({status:'ok',records:entRows,nextCursor:null,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
 assert.ok(url.endsWith('/entitlement-review-status'));
 if(entMode==='pending')await new Promise(resolve=>pending=resolve);
 const row=entRows.find(r=>r.requestId===body.requestId);
 const review={...body,planId:row.planId,quotedPrice:{revision:entMode==='revision'?'wrong':row.priceRevision,amount:entMode==='amount'?'99.00':row.amount,currency:entMode==='currency'?'KHR':row.currency},quoteStatus:entMode==='cancelled'?'cancelled':'quote_review',reviewStatus:entMode==='cancelled'?'quotation_cancelled':'further_review_required',lastReviewedAt:'2026-12-05T02:00:00.000001Z',historicalReviewOnly:true,currentEligibilityVerified:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,startsAt:null,expiresAt:null,reason:'PRIVATE'};
 return new Response(JSON.stringify({status:'ok',review}),{status:200,headers:{'content-type':'application/json'}});
}});
assert.equal(ent('Load').disabled,true);el('Company').value=company;el('Company').fire('change');await h('Load').fire('click');
assert.deepEqual(ent('Request').children.map(o=>o.value),['',paidAd,paidJob]);
ent('Request').value=paidJob;ent('Request').fire('change');assert.equal(ent('Load').disabled,true);
ent('Target').value='invalid';ent('Target').fire('input');assert.equal(ent('Load').disabled,true);
ent('Target').value=targetJob;ent('Target').fire('input');assert.equal(ent('Load').disabled,false);
await ent('Load').fire('click');assert.deepEqual(entCalls.at(-1).body,{companyId:company,requestId:paidJob,targetKind:'job',targetId:targetJob});
assert.match(ent('Status').children[0].textContent,/Further review required/);assert.match(ent('Status').children[1].textContent,/12.50 USD/);assert.ok(!ent('Status').children.some(p=>p.textContent.includes('PRIVATE')));
locale='zh';view.sync();assert.match(ent('Status').children[0].textContent,/需要进一步审核/);locale='en';view.sync();
for(const failure of ['revision','amount','currency','cancelled']){entMode=failure;await ent('Load').fire('click');assert.equal(ent('Status').children.length,1);assert.match(ent('Status').children[0].textContent,/unavailable/);}
entMode='normal';await ent('Load').fire('click');assert.match(ent('Status').children[0].textContent,/Further review required/);
ent('Target').value=id(96);ent('Target').fire('input');assert.equal(ent('Status').children.length,0);
await ent('Load').fire('click');assert.equal(entCalls.at(-1).body.targetId,id(96));assert.match(ent('Status').children[1].textContent,/12.50 USD/);
await h('Load').fire('click');assert.equal(ent('Status').children.length,0);assert.equal(ent('Load').disabled,false);
entRows[1]={...entRows[1],status:'cancelled'};await h('Load').fire('click');assert.equal(ent('Status').children.length,0);
entMode='cancelled';await ent('Load').fire('click');assert.match(ent('Status').children[0].textContent,/Quotation cancelled/);
entMode='normal';await ent('Load').fire('click');assert.match(ent('Status').children[0].textContent,/unavailable/);
entRows[1]={...entRows[1],status:'quote_review'};await h('Load').fire('click');
console.log('PASS employer entitlement scope refresh, target replacement, cancellation and stale-result clearing');
entMode='normal';ent('Request').value=paidAd;ent('Request').fire('change');assert.equal(ent('Status').children.length,0);
ent('Target').value=targetAd;ent('Target').fire('input');await ent('Load').fire('click');assert.deepEqual(entCalls.at(-1).body,{companyId:company,requestId:paidAd,targetKind:'advertisement',targetId:targetAd});assert.match(ent('Status').children[1].textContent,/25.00 USD/);
entMode='pending';const entTask=ent('Load').fire('click');await new Promise(r=>setImmediate(r));assert.equal(h('Load').disabled,true);
session={...initial,generation:91,verifiedEmployer:false};view.sync();pending();await entTask;assert.equal(entCalls.at(-1).signal.aborted,true);assert.equal(ent('Status').children.length,0);assert.equal(ent('Load').disabled,true);
view.destroy();assert.equal(ent('Load').events.size,0);
console.log('PASS employer entitlement status workspace exact quotation, target type, localization and logout');


// Lifecycle dashboard must use the selected immutable quotation, not merely
// a successful API response. Target dates never represent paid service dates.
for(const suffix of ['NoticeDays','Lifecycle','LifecycleResult'])nodes.set('employerEntitlement'+suffix,new Element());
session={...initial,generation:120};locale='en';let lifeMode='normal',lifeCalls=[];
view=mountEmployerServiceView({...config,enabled:true,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);lifeCalls.push({url,body,signal:options.signal});
 if(url.endsWith('/service-history'))return new Response(JSON.stringify({status:'ok',records:entRows,nextCursor:null,paymentActionsEnabled:false}),{status:200,headers:{'content-type':'application/json'}});
 assert.ok(url.endsWith('/service-lifecycle-review'));
 if(lifeMode==='pending')await new Promise(resolve=>pending=resolve);
 const row=entRows.find(r=>r.requestId===body.requestId);
 const review={...body,planId:row.planId,quotedPrice:{revision:lifeMode==='revision'?'wrong':row.priceRevision,amount:lifeMode==='amount'?'99.00':row.amount,currency:lifeMode==='currency'?'KHR':row.currency},quoteStatus:row.status,targetWindow:'expiring_within_horizon',targetStartsAt:null,targetExpiresAt:'2026-12-12T02:00:00.000Z',targetExpiryReviewNeeded:true,renewalReview:row.status==='cancelled'?'quotation_cancelled':'verified_service_period_required',lastReviewedAt:'2026-12-05T01:00:00.000001Z',historicalReviewOnly:true,currentEligibilityVerified:false,servicePeriodVerified:false,renewalAuthorized:lifeMode==='unsafe',renewalCreated:false,entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false,notificationSent:false,startsAt:null,expiresAt:null,reason:'PRIVATE'};
 if(lifeMode==='foreign')review.targetId=id(99);
 return new Response(JSON.stringify({status:'ok',review}),{status:200,headers:{'content-type':'application/json'}});
}});
assert.equal(ent('Lifecycle').disabled,true);
el('Company').value=company;el('Company').fire('change');await h('Load').fire('click');
ent('Request').value=paidJob;ent('Request').fire('change');ent('Target').value=targetJob;ent('Target').fire('input');
assert.equal(ent('NoticeDays').value,'7');assert.equal(ent('Lifecycle').disabled,false);
for(const value of ['0','31','1.5','']){ent('NoticeDays').value=value;ent('NoticeDays').fire('input');assert.equal(ent('Lifecycle').disabled,true);}
ent('NoticeDays').value='7';ent('NoticeDays').fire('input');await ent('Lifecycle').fire('click');
assert.deepEqual(lifeCalls.at(-1).body,{companyId:company,requestId:paidJob,targetKind:'job',targetId:targetJob,noticeDays:7});
assert.match(ent('LifecycleResult').children[0].textContent,/Target expiring soon/);
assert.match(ent('LifecycleResult').children[1].textContent,/Verified paid service period required/);
assert.match(ent('LifecycleResult').children[2].textContent,/12.50 USD/);
assert.ok(!ent('LifecycleResult').children.some(p=>p.textContent.includes('PRIVATE')));
locale='zh';view.sync();assert.match(ent('LifecycleResult').children[0].textContent,/对象即将到期/);
locale='km';view.sync();assert.match(ent('LifecycleResult').children[0].textContent,/គោលដៅជិតផុតកំណត់/);
locale='en';view.sync();
ent('NoticeDays').value='14';ent('NoticeDays').fire('input');assert.equal(ent('LifecycleResult').children.length,0);
await ent('Lifecycle').fire('click');assert.equal(lifeCalls.at(-1).body.noticeDays,14);
for(const failure of ['revision','amount','currency','unsafe','foreign']){lifeMode=failure;await ent('Lifecycle').fire('click');assert.equal(ent('LifecycleResult').children.length,1);assert.match(ent('LifecycleResult').children[0].textContent,/unavailable/);}
lifeMode='normal';await ent('Lifecycle').fire('click');await h('Load').fire('click');assert.equal(ent('LifecycleResult').children.length,0);
ent('Request').value=paidAd;ent('Request').fire('change');ent('Target').value=targetAd;ent('Target').fire('input');await ent('Lifecycle').fire('click');
assert.equal(lifeCalls.at(-1).body.targetKind,'advertisement');assert.match(ent('LifecycleResult').children[2].textContent,/25.00 USD/);
lifeMode='pending';const lifeTask=ent('Lifecycle').fire('click');await new Promise(resolve=>setImmediate(resolve));assert.equal(h('Load').disabled,true);assert.equal(ent('NoticeDays').disabled,true);
session={...initial,generation:121,verifiedEmployer:false};view.sync();pending();await lifeTask;
assert.equal(lifeCalls.at(-1).signal.aborted,true);assert.equal(ent('LifecycleResult').children.length,0);assert.equal(ent('Lifecycle').disabled,true);
view.destroy();assert.equal(ent('Lifecycle').events.size,0);assert.equal(ent('NoticeDays').events.size,0);
console.log('PASS employer lifecycle dashboard scope, quotation integrity, expiration horizon, localization and logout');
