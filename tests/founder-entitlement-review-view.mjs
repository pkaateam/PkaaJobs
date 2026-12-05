import assert from 'node:assert/strict';
import {mountFounderEntitlementReviewView} from '../client/proposals/founder-entitlement-review-view.mjs';
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const founder=id(1),scope={companyId:id(2),requestId:id(3),targetKind:'job',targetId:id(4)},eventId=id(5),ts='2026-12-05T00:00:00.000001Z',origin='https://fixture.example.invalid',fingerprint='a'.repeat(64);
const initial={owner:founder,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
const flags={entitlementGranted:false,promotionActivated:false,paymentCollected:false,autoRenewalEnabled:false};
const quote={companyId:scope.companyId,requestId:scope.requestId,requestedBy:id(6),planId:'featured-weekly',priceRevision:'v1',amount:'12.50',currency:'USD',status:'quote_review'};
const target={id:scope.targetId,companyId:scope.companyId,kind:'job',status:'approved',isSponsored:false,expiresAt:null};
const readiness={...scope,planId:quote.planId,priceRevision:quote.priceRevision,publicationEventId:id(7),subscriptionReviewEventId:id(8),reviewStatus:'financial_and_policy_review_required',blockers:[],eligibleForFurtherReview:true,financialAcceptanceVerified:false,startsAt:null,expiresAt:null,...flags};
const decision={...scope,expectedFingerprint:fingerprint,expectedPreviousEventId:null,decision:'defer',reason:'Synthetic promotion review',confirmed:true};
let session=initial,mode='normal',current=null,calls=[],pending;
const config={origin,founderId:founder,getSession:()=>session,ensureSession:async()=>{},newId:()=>eventId,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);calls.push({url,body,signal:options.signal});
 let status=200,payload;
 if(url.endsWith('/entitlement-review-inspect')){
  if(mode==='pending')await new Promise(resolve=>pending=resolve);
  payload={status:'ok',review:{quote:{...quote,private:'PRIVATE'},target,readiness:{...readiness,promotionActivated:mode==='activation'},previousEventId:current?.eventId??null,evidenceFingerprint:current?'b'.repeat(64):fingerprint,...flags}};
 }else if(url.endsWith('/entitlement-review-decision')){
  current={...scope,planId:quote.planId,priceRevision:quote.priceRevision,eventId:body.eventId,previousEventId:body.expectedPreviousEventId,publicationEventId:id(7),subscriptionReviewEventId:id(8),decision:body.decision,reason:body.reason,evidenceFingerprint:body.expectedFingerprint,createdAt:ts};
  if(mode==='lost')throw Error('Lost response');
  status=201;payload={status:'recorded',event:{...current,recorded:true,...flags}};
 }else{
  const records=current?[{...current,reason:mode==='mismatch'?'Different review reason':current.reason}]:[];
  if(mode==='absent')records.length=0;
  if(mode==='foreign-event'&&records.length)records[0]={...records[0],eventId:id(99)};
  payload={status:'ok',page:{...scope,current:mode==='absent'?null:current,records,nextCursor:mode==='unexpected-cursor'?{event_id:eventId,created_at:ts}:null,...flags,paymentCollected:mode==='history-activation'}};
 }
 return new Response(JSON.stringify(payload),{status,headers:{'content-type':'application/json'}});
}};

class Element{
 constructor(){this.value='';this.checked=false;this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 fire(k){if(!this.disabled)return this.events.get(k)?.();}
}
const names=['Controls','Company','Request','Target','Kind','Inspect','History','Next','Recover','Decision','Reason','Confirm','Submit','Status','Evidence','Records'];
const nodes=new Map(names.map(k=>['founderEntitlement'+k,new Element()]));
const n=k=>nodes.get('founderEntitlement'+k);
let locale='en';
const options={...config,document:{getElementById:k=>nodes.get(k),createElement:()=>new Element()},getLocale:()=>locale};
let view=mountFounderEntitlementReviewView(options);assert.equal(n('Controls').disabled,true);view.destroy();
view=mountFounderEntitlementReviewView({...options,enabled:true});assert.equal(n('Inspect').disabled,true);
for(const [k,v] of [['Company',scope.companyId],['Request',scope.requestId],['Target',scope.targetId]]){n(k).value=v;n(k).fire('input');}
await n('Inspect').fire('click');assert.match(n('Evidence').children[0].textContent,/12.50 USD/);
n('Reason').value='Synthetic promotion review';n('Reason').fire('input');
assert.equal(n('Submit').disabled,true);n('Confirm').checked=true;n('Confirm').fire('change');assert.equal(n('Submit').disabled,false);
n('Reason').value='Changed promotion review';n('Reason').fire('input');assert.equal(n('Confirm').checked,false);assert.equal(n('Submit').disabled,true);
n('Confirm').checked=true;n('Confirm').fire('change');mode='lost';await n('Submit').fire('click');
assert.equal(n('Recover').disabled,false);assert.equal(n('Submit').disabled,true);
mode='normal';await n('Recover').fire('click');assert.equal(n('Recover').disabled,true);
assert.match(n('Status').children[0].textContent,/Decision recorded/);assert.equal(n('Reason').value,'');
n('Reason').value='Another review decision';n('Reason').fire('input');assert.equal(n('Confirm').disabled,true);
locale='zh';view.sync();assert.match(n('Status').children[0].textContent,/决定已记录/);
await n('Inspect').fire('click');assert.equal(n('Confirm').disabled,false);
await n('History').fire('click');assert.equal(n('Confirm').disabled,true);
assert.equal(calls.filter(c=>c.url.endsWith('/entitlement-review-decision')).length,1);
mode='pending';const task=n('Inspect').fire('click');await new Promise(resolve=>setImmediate(resolve));
session={...initial,generation:2,verifiedAdmin:false};view.sync();pending();await task;
assert.equal(calls.at(-1).signal.aborted,true);assert.equal(n('Evidence').children.length,0);assert.equal(n('Records').children.length,0);assert.equal(n('Submit').disabled,true);
view.destroy();assert.equal(n('Submit').events.size,0);
console.log('PASS founder promotion dashboard explicit consent, exact recovery, localization and session cleanup');
