import assert from 'node:assert/strict';
import {mountFounderPricingView} from '../client/proposals/founder-pricing-view.mjs';
class Element{
 constructor(tag='div'){this.tag=tag;this.value='';this.checked=false;this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(event,fn){this.events.set(event,fn);}
 removeEventListener(event,fn){if(this.events.get(event)===fn)this.events.delete(event);}
 fire(event){if(!this.disabled)return this.events.get(event)?.();}
}
const ids=['Controls','Plan','Revision','Amount','Currency','Confirm','Record','History','Lookup','Next','Status','Records'];
const nodes=new Map(ids.map(id=>['founderPricing'+id,new Element()]));
const el=id=>nodes.get('founderPricing'+id),document={getElementById:id=>nodes.get(id),createElement:tag=>new Element(tag)};
const founder='00000000-0000-0000-0000-000000000001',origin='https://fixture.example.invalid',token='synthetic.fixture.token',ts='2026-12-03T11:00:00.000001Z';
const initial={owner:founder,generation:1,verifiedAdmin:true,accessToken:token};
let session=initial,locale='en',calls=[],mode='normal',stored=null,pending;
const config={origin,founderId:founder,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,fetchImpl:async(url,options)=>{
 const body=JSON.parse(options.body);calls.push({url,body,signal:options.signal});
 if(url.endsWith('/price-record')){
  stored={planId:body.planId,revision:body.revision,amount:body.amount,currency:body.currency};
  if(mode==='lost')throw Error('Lost response');
  return new Response(JSON.stringify({status:'recorded',price:{...stored,recorded:true,published:false,checkoutEnabled:false,entitlementGranted:false}}),{status:201,headers:{'content-type':'application/json'}});
 }
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 return new Response(JSON.stringify({status:'ok',page:{records:stored?[{...stored,approvedAt:ts,approvedBy:'PRIVATE'}]:[],nextCursor:null,paymentActionsEnabled:false,publicationActionsEnabled:false}}),{status:200,headers:{'content-type':'application/json'}});
}};
let view=mountFounderPricingView(config);assert.equal(el('Record').disabled,true);assert.equal(el('History').disabled,true);view.destroy();
view=mountFounderPricingView({...config,enabled:true});assert.equal(el('History').disabled,false);assert.equal(el('Record').disabled,true);
el('Revision').value='fixture-v1';el('Revision').fire('input');el('Amount').value='12.50';el('Amount').fire('input');
assert.equal(el('Record').disabled,true);
el('Confirm').checked=true;el('Confirm').fire('change');assert.equal(el('Record').disabled,false);
el('Amount').value='13.50';el('Amount').fire('input');assert.equal(el('Confirm').checked,false);assert.equal(el('Record').disabled,true);
el('Confirm').checked=true;el('Confirm').fire('change');assert.equal(el('Record').disabled,false);
el('Amount').value='14.50';await el('Record').fire('click');assert.equal(calls.length,0);assert.equal(el('Confirm').checked,false);assert.equal(el('Record').disabled,true);
el('Confirm').checked=true;el('Confirm').fire('change');mode='lost';await el('Record').fire('click');
assert.equal(el('Record').disabled,true);assert.match(el('Status').children[0].textContent,/Outcome unconfirmed/);
mode='normal';await el('Lookup').fire('click');assert.equal(calls.at(-1).body.revision,'fixture-v1');assert.match(el('Status').children[0].textContent,/Not published/);assert.ok(!JSON.stringify(el('Records')).includes('PRIVATE'));
locale='zh';view.sync();assert.match(el('Status').children[0].textContent,/尚未发布/);
mode='pending';const task=el('History').fire('click');await new Promise(r=>setImmediate(r));session={...initial,generation:2,verifiedAdmin:false};view.sync();pending();await task;
assert.equal(calls.at(-1).signal.aborted,true);assert.equal(el('Status').children.length,0);assert.equal(el('Records').children.length,0);assert.equal(el('Revision').value,'');assert.equal(el('History').disabled,true);
view.destroy();assert.equal(el('History').events.size,0);
console.log('PASS founder pricing view consent reset, lost-response recovery, localization, private projection and identity cleanup');
