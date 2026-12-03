import assert from 'node:assert/strict';
import {mountFounderPublicationView} from '../client/proposals/founder-publication-view.mjs';
class Element{
 constructor(){this.value='';this.checked=false;this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(event,fn){this.events.set(event,fn);}
 removeEventListener(event,fn){if(this.events.get(event)===fn)this.events.delete(event);}
 fire(event){if(!this.disabled)return this.events.get(event)?.();}
}
const names=['Controls','Plan','Revision','Decision','Refresh','Inspect','Confirm','Submit','Recover','Next','Status','Records','Current','Price'];
const nodes=new Map(names.map(k=>['founderPublication'+k,new Element()]));
const el=k=>nodes.get('founderPublication'+k),document={getElementById:k=>nodes.get(k),createElement:()=>new Element()};
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0'),founder=id(1),origin='https://fixture.example.invalid',ts='2026-12-03T11:00:00.000001Z';
const initial={owner:founder,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,locale='en',calls=[],head=null,events=[],mode='normal',counter=10;
const price={planId:'featured-single',revision:'v1',amount:'12.50',currency:'USD'};
const config={origin,founderId:founder,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,newId:()=>id(++counter),fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);calls.push({url,body});
 let payload,status=200;
 if(url.endsWith('/price-revisions'))payload={status:'ok',page:{records:body.revision===price.revision?[{...price,approvedAt:ts,private:'PRIVATE'}]:[],nextCursor:null,paymentActionsEnabled:false,publicationActionsEnabled:false}};
 else if(url.endsWith('/price-publication-history'))payload={status:'ok',page:{current:head,records:body.eventId?events.filter(e=>e.eventId===body.eventId):events,nextCursor:null,paymentActionsEnabled:false,publicLaunchEnabled:false}};
 else{
  const event={...price,eventId:body.eventId,previousEventId:body.expectedPreviousEventId,decision:body.decision,createdAt:ts};
  head={...event,selectedForQuotation:body.decision==='publish'};events.unshift(event);
  if(mode==='lost')throw Error('Lost response');
  status=201;payload={status:'recorded',event:{...event,selectedForQuotation:head.selectedForQuotation,recorded:true,paymentActionsEnabled:false,entitlementGranted:false,publicLaunchEnabled:false}};
 }
 return new Response(JSON.stringify(payload),{status,headers:{'content-type':'application/json'}});
}};
let view=mountFounderPublicationView(config);assert.equal(el('Inspect').disabled,true);view.destroy();
view=mountFounderPublicationView({...config,enabled:true});
assert.equal(el('Submit').disabled,true);el('Revision').value='v1';el('Revision').fire('input');await el('Inspect').fire('click');
assert.match(el('Price').children[0].textContent,/12.50 USD/);assert.match(el('Current').children[0].textContent,/No current selection/);assert.equal(el('Submit').disabled,true);
el('Confirm').checked=true;el('Confirm').fire('change');assert.equal(el('Submit').disabled,false);
el('Decision').value='withdraw';el('Decision').fire('change');assert.equal(el('Confirm').checked,false);assert.equal(el('Submit').disabled,true);
el('Decision').value='publish';el('Decision').fire('change');el('Confirm').checked=true;el('Confirm').fire('change');
mode='lost';await el('Submit').fire('click');assert.equal(el('Submit').disabled,true);assert.equal(el('Recover').disabled,false);assert.match(el('Status').children[0].textContent,/unconfirmed/);
mode='normal';await el('Recover').fire('click');assert.equal(el('Recover').disabled,true);assert.equal(el('Submit').disabled,true);assert.match(el('Current').children[0].textContent,/publish/);
await el('Inspect').fire('click');el('Decision').value='withdraw';el('Decision').fire('change');el('Confirm').checked=true;el('Confirm').fire('change');assert.equal(el('Submit').disabled,false);
await el('Submit').fire('click');assert.equal(calls.at(-1).body.decision,'withdraw');assert.equal(calls.at(-1).body.expectedPreviousEventId,id(11));assert.equal(el('Submit').disabled,true);
await el('Refresh').fire('click');locale='zh';view.sync();assert.match(el('Current').children[0].textContent,/当前决定/);
session={...initial,generation:2,verifiedAdmin:false};view.sync();for(const k of ['Price','Current','Records','Status'])assert.equal(el(k).children.length,0);assert.equal(el('Submit').disabled,true);view.destroy();
console.log('PASS publication dashboard verified price, explicit consent, lost event recovery, withdrawal and session cleanup');
