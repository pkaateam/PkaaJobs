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
