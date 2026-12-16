import assert from 'node:assert/strict';
import {mountFounderSubscriptionReviewView} from '../client/proposals/founder-subscription-review-view.mjs';
class Element{
 constructor(){this.value='';this.checked=false;this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 fire(k){if(!this.disabled)return this.events.get(k)?.();}
}
const names=['Controls','Company','Request','Load','Decision','Reason','Confirm','Submit','Recover','Next','Status','Quote','Current','Records'];
const nodes=new Map(names.map(k=>['founderSubscription'+k,new Element()]));
const n=k=>nodes.get('founderSubscription'+k);
const document={getElementById:k=>nodes.get(k),createElement:()=>new Element()};
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),companyId=id(2),requestId=id(3),eventId=id(4),ts='2026-12-03T11:00:00.000001Z';
const initial={owner:founder,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
const quote={companyId,requestId,planId:'featured-weekly',priceRevision:'v1',amount:'12.50',currency:'USD',status:'quote_review'};
const flags={subscriptionCreated:false,paymentCollected:false,entitlementGranted:false,autoRenewalEnabled:false,activationEnabled:false};
let session=initial,locale='en',mode='normal',current=null,calls=[],pending;
const config={document,origin:'https://fixture.invalid',founderId:founder,getSession:()=>session,getLocale:()=>locale,ensureSession:async()=>{},newId:()=>eventId,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);calls.push({url,body,signal:options.signal});
 if(url.endsWith('/subscription-review-decision')){
  current={companyId,requestId,planId:quote.planId,priceRevision:quote.priceRevision,eventId:body.eventId,previousEventId:body.expectedPreviousEventId,decision:body.decision,reason:body.reason,createdAt:ts};
  if(mode==='lost')throw Error('Response lost');
  return new Response(JSON.stringify({status:'recorded',event:{...current,recorded:true,...flags}}),{status:201,headers:{'content-type':'application/json'}});
 }
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 return new Response(JSON.stringify({status:'ok',page:{quote,current,records:current?[current]:[],nextCursor:null,...flags}}),{status:200,headers:{'content-type':'application/json'}});
}};
let view=mountFounderSubscriptionReviewView(config);assert.equal(n('Controls').disabled,true);view.destroy();
view=mountFounderSubscriptionReviewView({...config,enabled:true});
assert.equal(n('Submit').disabled,true);assert.equal(n('Load').disabled,true);
n('Company').value=companyId;n('Company').fire('input');n('Request').value=requestId;n('Request').fire('input');await n('Load').fire('click');
assert.match(n('Quote').children[0].textContent,/12.50 USD/);
assert.match(n('Quote').children[1].textContent,/Review only. No payment/);
assert.match(n('Quote').children[2].textContent,/Review the current quotation/);
const beforeLocaleCalls=calls.length;
locale='km';view.sync();assert.match(n('Quote').children[1].textContent,/សម្រាប់ពិនិត្យប៉ុណ្ណោះ/);
locale='zh-Hans';view.sync();assert.match(n('Quote').children[2].textContent,/审核当前报价/);
locale='en';view.sync();assert.equal(calls.length,beforeLocaleCalls);

n('Decision').value='defer';n('Decision').fire('change');n('Reason').value='Synthetic review decision';n('Reason').fire('input');assert.equal(n('Submit').disabled,true);
n('Confirm').checked=true;n('Confirm').fire('change');assert.equal(n('Submit').disabled,false);
n('Reason').value='Changed review reason';n('Reason').fire('input');assert.equal(n('Submit').disabled,true);
n('Confirm').checked=true;n('Confirm').fire('change');mode='lost';await n('Submit').fire('click');
assert.equal(n('Submit').disabled,true);assert.equal(n('Recover').disabled,false);assert.match(n('Status').children[0].textContent,/Outcome unconfirmed/);
mode='normal';await n('Recover').fire('click');assert.equal(calls.at(-1).body.eventId,eventId);assert.equal(n('Recover').disabled,true);assert.equal(calls.filter(c=>c.url.endsWith('/subscription-review-decision')).length,1);
locale='zh';view.sync();assert.match(n('Current').children[0].textContent,/暂缓/);
assert.match(n('Quote').children[2].textContent,/审核已暂缓/);
locale='en';view.sync();assert.match(n('Quote').children[2].textContent,/Review deferred/);
current={...current,decision:'eligible_for_review'};await n('Load').fire('click');
assert.match(n('Quote').children[2].textContent,/further review only/);
current={...current,decision:'reject'};await n('Load').fire('click');
assert.match(n('Quote').children[2].textContent,/does not grant benefits/);
quote.status='cancelled';await n('Load').fire('click');
assert.match(n('Quote').children[2].textContent,/Quotation cancelled/);
assert.match(n('Quote').children[1].textContent,/No payment, subscription activation/);
assert.equal(calls.filter(c=>c.url.endsWith('/subscription-review-decision')).length,1);

mode='pending';const task=n('Load').fire('click');await new Promise(resolve=>setImmediate(resolve));
session={...initial,generation:2,verifiedAdmin:false};view.sync();pending();await task;
assert.equal(calls.at(-1).signal.aborted,true);assert.equal(n('Quote').children.length,0);assert.equal(n('Submit').disabled,true);view.destroy();assert.equal(n('Submit').events.size,0);
console.log('PASS founder subscription dashboard: explicit consent, uncertain-event recovery, localization and logout cleanup');
