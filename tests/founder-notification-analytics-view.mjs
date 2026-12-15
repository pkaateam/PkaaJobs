import assert from 'node:assert/strict';
import {mountFounderNotificationAnalyticsView as mount} from '../client/proposals/founder-notification-analytics-view.mjs';
import {summarizeFounderNotificationAnalytics as summarize} from '../server/proposals/telegram-founder-notification-analytics.mjs';
class Element{
 constructor(){this.value='';this.disabled=true;this.children=[];this.events=new Map();this.attributes=new Map();this.textContent='';}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(k,v){this.attributes.set(k,v);}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 fire(k){return this.events.get(k)?.();}
}
const keys=['Controls','Start','End','Period','Load','Export','Status','Summary','Chart','Categories','Table'];
const nodes=new Map(keys.map(k=>['founderNoticeAnalytics'+k,new Element()]));
const n=k=>nodes.get('founderNoticeAnalytics'+k),document={getElementById:k=>nodes.get(k),createElement:()=>new Element()};
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const at='2026-12-01T00:00:00.000001Z',auth='2026-12-01T00:00:00.000002Z';
const rows=[{receiptId:id(1),eventId:id(11),botRole:'founder',kind:'security_alert',outcome:'uncertain',createdAt:at,authorizedAt:auth},{receiptId:id(2),eventId:id(12),botRole:'founder',kind:'daily_report',outcome:'delivered',createdAt:at,authorizedAt:auth}];
const founderId=id(50),initial={owner:founderId,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,locale='en',mode='normal',calls=[],saved=[],pending;
const config={origin:'https://fixture.invalid',founderId,document,getSession:()=>session,getLocale:()=>locale,ensureSession:async()=>{},saveFile:(name,content)=>saved.push({name,content}),fetchImpl:async(url,options)=>{
 const filter=JSON.parse(options.body);calls.push({filter,options});
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 if(mode==='fail')throw Error('Unavailable');
 const population=(mode==='empty'?[]:mode==='changed'?rows.slice(1):rows).filter(r=>r.createdAt.slice(0,10)>=filter.startDate&&r.createdAt.slice(0,10)<filter.endDate);
 return new Response(JSON.stringify({status:'ok',report:summarize({...filter,rows:population,complete:true})}),{status:200,headers:{'content-type':'application/json'}});
}};
const choose=()=>{n('Start').value='2026-12-01';n('End').value='2026-12-03';n('Period').value='day';n('Period').fire('change');};
let view=mount(config);assert.equal(n('Load').disabled,true);view.destroy();
view=mount({...config,enabled:true});assert.equal(n('Load').disabled,true);choose();assert.equal(n('Load').disabled,false);assert.equal(calls.length,0);
await n('Load').fire('click');assert.equal(n('Summary').children[0].children[1].textContent,'2');assert.equal(n('Chart').children.length,3);assert.equal(n('Chart').children[1].children[1].value,2);assert.equal(n('Categories').children.length,5);assert.equal(n('Table').children.length,2);assert.equal(n('Export').disabled,false);
assert.match(n('Chart').children[1].children[1].attributes.get('aria-label'),/Recorded receipts: 2/);
await n('Export').fire('click');assert.equal(saved.length,1);assert.equal(saved[0].name,'pkaajobs-founder-notification-analytics.csv');assert.doesNotMatch(saved[0].content,/00000000/);
mode='changed';await n('Export').fire('click');assert.equal(saved.length,1);assert.match(n('Status').children[1].textContent,/Report changed/);assert.equal(n('Summary').children[0].children[1].textContent,'1');
locale='zh';view.sync();assert.match(n('Status').children[0].textContent,/UTC/);assert.match(n('Chart').children[0].textContent,/回执/);
// Editing a date must invalidate the visible report immediately, before blur.
assert.equal(n('Status').attributes.get('aria-live'),'polite');
n('End').value='2026-12-04';n('End').fire('input');
assert.equal(n('Summary').children.length,0,'stale date report');
assert.equal(n('Export').disabled,true);choose();
mode='normal';await n('Load').fire('click');
mode='pending';const changingDate=n('Load').fire('click');await new Promise(resolve=>setImmediate(resolve));
assert.equal(n('Summary').attributes.get('aria-busy'),'true');
n('Start').value='2026-11-30';n('Start').fire('input');
assert.equal(calls.at(-1).options.signal.aborted,true);pending();await changingDate;
assert.equal(n('Summary').children.length,0);assert.equal(n('Export').disabled,true);
assert.equal(n('Summary').attributes.get('aria-busy'),'false');choose();
mode='empty';await n('Load').fire('click');assert.match(n('Status').children[1].textContent,/无保留回执/);
mode='fail';await n('Load').fire('click');assert.equal(n('Export').disabled,true);assert.equal(n('Table').children.length,0);
mode='normal';await n('Load').fire('click');mode='pending';const task=n('Export').fire('click');await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};view.sync();pending();await task;
assert.equal(saved.length,1);assert.equal(calls.at(-1).options.signal.aborted,true);assert.equal(n('Export').disabled,true);for(const k of ['Status','Summary','Chart','Categories','Table'])assert.equal(n(k).children.length,0);
view.destroy();assert.equal(n('Load').events.size,0);
console.log('PASS founder notification analytics dashboard: dates, aggregate charts, locale, fresh export and logout isolation');
