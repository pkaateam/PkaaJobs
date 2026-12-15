import assert from 'node:assert/strict';
import {createFounderSubscriptionReviewClient} from '../client/proposals/founder-subscription-review-client.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),companyId=id(2),requestId=id(3),eventId=id(4),origin='https://fixture.example.invalid',ts='2026-12-03T11:00:00.000001Z';
const initial={owner:founder,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
const quote={companyId,requestId,planId:'featured-weekly',priceRevision:'v1',amount:'12.50',currency:'USD',status:'quote_review'};
const flags={subscriptionCreated:false,paymentCollected:false,entitlementGranted:false,autoRenewalEnabled:false,activationEnabled:false};
const filter={companyId,requestId},decision={...filter,planId:quote.planId,priceRevision:quote.priceRevision,expectedAmount:quote.amount,expectedCurrency:quote.currency,expectedStatus:quote.status,expectedPreviousEventId:null,decision:'defer',reason:'Synthetic review decision',confirmed:true};
let session=initial,mode='normal',current=null,records=[],calls=[],pending;
const config={origin,founderId:founder,getSession:()=>session,ensureSession:async()=>{},newId:()=>eventId,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);calls.push({url,body,signal:options.signal});
 let payload,status=200;
 if(url.endsWith('/subscription-review-decision')){
  current={...filter,planId:quote.planId,priceRevision:quote.priceRevision,eventId:body.eventId,previousEventId:body.expectedPreviousEventId,decision:body.decision,reason:body.reason,createdAt:ts};records=[current];
  if(mode==='lost')throw Error('Lost response');
  status=201;payload={status:'recorded',event:{...current,recorded:true,...flags}};
 }else{
  if(mode==='pending')await new Promise(resolve=>pending=resolve);
  const head=mode==='mismatch'?{...current,reason:'Different review reason'}:current;
  payload={status:'ok',page:{quote:{...quote,private:'PRIVATE'},current:head,records:body.eventId?records.filter(r=>r.eventId===body.eventId):records,nextCursor:null,...flags}};
 }
 return new Response(JSON.stringify(payload),{status,headers:{'content-type':'application/json'}});
}};
await assert.rejects(()=>createFounderSubscriptionReviewClient(config).history(filter));
const client=createFounderSubscriptionReviewClient({...config,enabled:true});
await assert.rejects(()=>client.decide(decision));assert.equal(calls.length,0);
let page=await client.history(filter);assert.equal(page.quote.amount,'12.50');assert.equal(page.current,null);assert.ok(!JSON.stringify(page).includes('PRIVATE'));
await assert.rejects(()=>client.decide({...decision,expectedAmount:'99.00'}));await assert.rejects(()=>client.decide({...decision,confirmed:false}));assert.equal(calls.length,1);
mode='lost';await assert.rejects(()=>client.decide(decision));assert.equal(client.status(companyId,requestId).state,'unconfirmed');
await assert.rejects(()=>client.decide(decision));assert.equal(calls.length,2);
mode='mismatch';await assert.rejects(()=>client.history({...filter,eventId,limit:1}));assert.equal(client.status(companyId,requestId).state,'unconfirmed');
mode='normal';page=await client.history({...filter,eventId,limit:1});assert.equal(page.current.eventId,eventId);assert.equal(client.status(companyId,requestId).state,'recorded');assert.equal(page.activationEnabled,false);
await assert.rejects(()=>client.decide({...decision,expectedPreviousEventId:eventId}),/Refresh exact quotation before confirming/);
assert.equal(calls.filter(c=>c.url.endsWith('/subscription-review-decision')).length,1);
mode='pending';const task=client.history(filter);await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};client.sync();pending();await assert.rejects(()=>task);assert.equal(calls.at(-1).signal.aborted,true);assert.equal(client.status(companyId,requestId),null);
console.log('PASS founder subscription review client quote checks, consent, exact recovery and session isolation');

session={...initial,generation:3};let refreshFailed=false,refreshCalls=0;
const refreshClient=createFounderSubscriptionReviewClient({...config,enabled:true,ensureSession:async()=>{if(refreshFailed)throw Error('Refresh unavailable');},fetchImpl:async()=>{
 refreshCalls++;
 return new Response(JSON.stringify({status:'ok',page:{quote,current:null,records:[],nextCursor:null,...flags}}),{status:200,headers:{'content-type':'application/json'}});
}});
await refreshClient.history(filter);
const inheritedCursor=Object.assign(Object.create({event_id:eventId,created_at:ts}),{extra:1,other:2});
await assert.rejects(()=>refreshClient.history({...filter,cursor:inheritedCursor}));assert.equal(refreshCalls,1);
refreshFailed=true;await assert.rejects(()=>refreshClient.history(filter));
refreshFailed=false;await assert.rejects(()=>refreshClient.decide(decision));assert.equal(refreshCalls,1);
await refreshClient.history(filter);assert.equal(refreshCalls,2);
console.log('PASS failed credential refresh invalidates subscription snapshot');


 // Regression: the recovered event is evidence, not consent for a new review.
 const {mountFounderSubscriptionReviewView}=await import('../client/proposals/founder-subscription-review-view.mjs');
 class ReviewElement {
  constructor(){this.value='';this.checked=false;this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
  replaceChildren(...nodes){this.children=nodes;}
  append(...nodes){this.children.push(...nodes);}
  addEventListener(event,fn){this.events.set(event,fn);}
  removeEventListener(event,fn){if(this.events.get(event)===fn)this.events.delete(event);}
  fire(event){if(!this.disabled)return this.events.get(event)?.();}
 }
 const controls=new Map(['Controls','Company','Request','Load','Decision','Reason','Confirm','Submit','Recover','Next','Status','Quote','Current','Records'].map(k=>[k,new ReviewElement()]));
 const el=k=>controls.get(k);
 session={...initial,generation:4};mode='normal';current=null;records=[];calls=[];
 const view=mountFounderSubscriptionReviewView({...config,enabled:true,document:{getElementById:k=>controls.get(k.replace('founderSubscription','')),createElement:()=>new ReviewElement()}});
 el('Company').value=companyId;el('Company').fire('input');el('Request').value=requestId;el('Request').fire('input');
 await el('Load').fire('click');
 el('Reason').value='Synthetic review decision';el('Reason').fire('input');
 el('Confirm').checked=true;el('Confirm').fire('change');assert.equal(el('Submit').disabled,false);
 mode='lost';await el('Submit').fire('click');assert.equal(el('Recover').disabled,false);assert.equal(el('Submit').disabled,true);
 mode='normal';await el('Recover').fire('click');
 assert.match(el('Status').children[0].textContent,/reload before another decision/);
 assert.equal(el('Reason').value,'');
 el('Reason').value='A new review decision';el('Reason').fire('input');
 assert.equal(el('Confirm').disabled,true);assert.equal(el('Submit').disabled,true);
 assert.equal(calls.filter(c=>c.url.endsWith('/subscription-review-decision')).length,1);
 await el('Load').fire('click');
 assert.equal(el('Confirm').disabled,false);
 el('Confirm').checked=true;el('Confirm').fire('change');assert.equal(el('Submit').disabled,false);
 view.destroy();assert.equal(el('Submit').disabled,true);
 console.log('PASS recovered founder review requires a fresh quotation load and new consent');
