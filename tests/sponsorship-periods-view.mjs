import assert from 'node:assert/strict';
import {mountSponsorshipPeriodsView} from '../client/proposals/sponsorship-periods-view.mjs';
import {summarizeSponsorshipPeriods} from '../server/proposals/sponsorship-reporting.mjs';
class Element{
 constructor(){this.value='';this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
 setAttribute(k,v){this[k]=v;}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 fire(k){if(!this.disabled)return this.events.get(k)?.();}
}
const names=['Controls','Granularity','Load','Status','Records','Previous','Next','Export'];
const nodes=new Map(names.map(k=>['adminBusinessPeriod'+k,new Element()]));
const n=k=>nodes.get('adminBusinessPeriod'+k),document={getElementById:k=>nodes.get(k),createElement:()=>new Element()};
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const records=Array.from({length:13},(_,i)=>({id:id(i+2),amount:'12.50',currency:i%2?'KHR':'USD',status:'paid',createdAt:'2026-12-'+String(i+1).padStart(2,'0')+'T11:00:00.000000Z'}));
const initial={owner:id(1),generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,locale='en',mode='normal',calls=[],pending,files=[],refreshMode='normal';
const config={origin:'https://fixture.invalid',document,getSession:()=>session,getLocale:()=>locale,ensureSession:async()=>{if(refreshMode==='revoked')session={...initial,generation:3,verifiedAdmin:false};if(refreshMode==='fail')throw Error('Refresh unavailable');},saveFile:(filename,content)=>files.push({filename,content}),fetchImpl:async(url,options)=>{
 calls.push({url,options});
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 if(mode==='fail')throw Error('Unavailable');
 return new Response(JSON.stringify({status:'ok',report:summarizeSponsorshipPeriods(mode==='empty'?[]:records,{complete:true,granularity:url.split('/').at(-1)})}),{status:200,headers:{'content-type':'application/json'}});
}};
let view=mountSponsorshipPeriodsView(config);assert.equal(n('Load').disabled,true);view.destroy();
view=mountSponsorshipPeriodsView({...config,enabled:true});
assert.equal(n('Granularity').value,'month');assert.equal(n('Load').disabled,false);assert.equal(calls.length,0);
n('Granularity').value='day';n('Granularity').fire('change');await n('Load').fire('click');
assert.equal(n('Records').children.length,12);assert.match(n('Records').children[0].children[0].textContent,/2026-12-13/);
assert.equal(n('Records').children[0].children[1].value,1);assert.equal(n('Records').children[0].children[1].max,1);
assert.equal(n('Export').disabled,false);await n('Export').fire('click');assert.equal(files.length,1);assert.equal(files[0].filename,'pkaajobs-sponsorship-day-review.csv');assert.ok(files[0].content.includes('day,UTC,record_created_at,2026-12-01,USD,paid,1,12.50'));assert.ok(files[0].content.includes('2026-12-13'));assert.ok(!files[0].content.includes(id(2)));
assert.equal(n('Next').disabled,false);n('Next').fire('click');assert.equal(n('Records').children.length,1);assert.equal(n('Next').disabled,true);assert.equal(n('Previous').disabled,false);
n('Previous').fire('click');assert.equal(n('Records').children.length,12);
locale='zh';view.sync();assert.match(n('Status').children[0].textContent,/UTC/);assert.match(n('Status').children[1].textContent,/付款记录/);
n('Granularity').value='year';n('Granularity').fire('change');assert.equal(n('Records').children.length,0);
locale='en';mode='empty';await n('Load').fire('click');assert.match(n('Records').children[0].textContent,/No recorded payments/);
mode='fail';await n('Load').fire('click');assert.match(n('Status').children[0].textContent,/unavailable/);assert.equal(n('Records').children.length,0);
mode='pending';const task=n('Load').fire('click');await new Promise(resolve=>setImmediate(resolve));assert.equal(n('Load').disabled,true);
session={...initial,generation:2,verifiedAdmin:false};view.sync();pending();await task;assert.equal(calls.at(-1).options.signal.aborted,true);assert.equal(n('Status').children.length,0);assert.equal(n('Records').children.length,0);assert.equal(n('Load').disabled,true);
view.destroy();assert.equal(n('Load').events.size,0);assert.equal(n('Export').events.size,0);
session=initial;mode='normal';view=mountSponsorshipPeriodsView({...config,enabled:true});await n('Load').fire('click');refreshMode='fail';await n('Export').fire('click');assert.equal(files.length,1);assert.equal(n('Export').disabled,true);refreshMode='normal';await n('Load').fire('click');refreshMode='revoked';await n('Export').fire('click');assert.equal(files.length,1);assert.equal(n('Records').children.length,0);assert.equal(n('Export').disabled,true);view.destroy();
console.log('PASS period analytics dashboard, paging, localization, failure handling and session cleanup');
