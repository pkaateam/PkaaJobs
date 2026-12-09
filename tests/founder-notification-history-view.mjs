import assert from 'node:assert/strict';
import {exportFounderNotificationCsv} from '../client/proposals/founder-notification-history-client.mjs';
import {mountFounderNotificationHistoryView} from '../client/proposals/founder-notification-history-view.mjs';
import {projectFounderNotificationHistory} from '../server/proposals/telegram-founder-notification-history.mjs';
class Element{
 constructor(){this.value='';this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 fire(k){return this.events.get(k)?.();}
}
const names=['Controls','Kind','Outcome','Load','Previous','Next','Status','Summary','Records','Export'];
const nodes=new Map(names.map(k=>['founderNoticeHistory'+k,new Element()]));
const n=k=>nodes.get('founderNoticeHistory'+k),document={getElementById:k=>nodes.get(k),createElement:()=>new Element()};
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const at='2026-12-05T08:00:00.000001Z',authorized='2026-12-05T08:00:00.000002Z';
const rows=Array.from({length:26},(_,i)=>({receiptId:id(26-i),eventId:id(126-i),botRole:'founder',kind:'daily_report',outcome:i===0?'uncertain':'delivered',createdAt:at,authorizedAt:authorized}));
const founderId=id(50),initial={owner:founderId,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,locale='en',mode='normal',calls=[],pending,saved=[];
const config={origin:'https://fixture.invalid',founderId,document,getSession:()=>session,getLocale:()=>locale,ensureSession:async()=>{},saveFile:(name,content)=>saved.push({name,content}),fetchImpl:async(url,options)=>{
 const filter=JSON.parse(options.body);calls.push({filter,options});
 if(mode==='pending')await new Promise(resolve=>pending=resolve);
 if(mode==='fail')throw Error('Unavailable');
 const matches=(mode==='changed'?rows.map((r,i)=>i===0?{...r,outcome:'delivered'}:r):rows).filter(r=>(!filter.cursor||r.receiptId<filter.cursor.receiptId)&&(!filter.outcome||r.outcome===filter.outcome)&&(!filter.kind||r.kind===filter.kind));
 return new Response(JSON.stringify({status:'ok',page:projectFounderNotificationHistory(matches.slice(0,filter.limit+1),filter)}),{status:200,headers:{'content-type':'application/json'}});
}};
let view=mountFounderNotificationHistoryView(config);assert.equal(n('Load').disabled,true);view.destroy();
view=mountFounderNotificationHistoryView({...config,enabled:true});assert.equal(n('Load').disabled,false);assert.equal(calls.length,0);
await n('Load').fire('click');assert.equal(n('Records').children.length,25);assert.equal(n('Next').disabled,false);assert.equal(n('Previous').disabled,true);
assert.match(n('Records').children[0].children[2].textContent,/Manual review required/);
assert.match(n('Status').children[0].textContent,/Displayed page only/);
assert.equal(n('Summary').children[0].children[3].textContent,'24');
assert.equal(n('Export').disabled,false);await n('Export').fire('click');assert.equal(saved.length,1);assert.equal(saved[0].name,'pkaajobs-founder-notification-page.csv');assert.equal(saved[0].content.trim().split('\r\n').length,26);assert.ok(!saved[0].content.includes(id(26)));assert.match(saved[0].content,/displayed_page_only,daily_report,uncertain/);
mode='changed';await n('Export').fire('click');assert.equal(saved.length,1);assert.match(n('Records').children[0].children[0].textContent,/Delivered/);mode='normal';await n('Load').fire('click');
await n('Next').fire('click');assert.equal(n('Records').children.length,1);assert.equal(n('Next').disabled,true);assert.equal(n('Previous').disabled,false);
await n('Previous').fire('click');assert.equal(n('Records').children.length,25);
locale='zh';view.sync();assert.match(n('Records').children[0].children[0].textContent,/创始人报告/);
n('Outcome').value='uncertain';n('Outcome').fire('change');assert.equal(n('Records').children.length,0);
await n('Load').fire('click');assert.equal(n('Records').children.length,1);assert.equal(calls.at(-1).filter.outcome,'uncertain');
n('Kind').value='ci_result';n('Kind').fire('change');await n('Load').fire('click');assert.match(n('Status').children[2].textContent,/无匹配回执/);assert.equal(n('Export').disabled,true);
locale='en';mode='fail';await n('Load').fire('click');assert.match(n('Status').children[0].textContent,/unavailable/);assert.equal(n('Records').children.length,0);
mode='pending';const task=n('Load').fire('click');await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:2,verifiedAdmin:false};view.sync();pending();await task;
assert.equal(calls.at(-1).options.signal.aborted,true);for(const k of ['Status','Summary','Records'])assert.equal(n(k).children.length,0);
assert.equal(n('Load').disabled,true);assert.equal(n('Outcome').value,'');view.destroy();assert.equal(n('Load').events.size,0);
assert.equal(n('Export').disabled,true);assert.equal(n('Export').events.size,0);
const base=projectFounderNotificationHistory(rows.slice(0,26),{limit:25});
const file=exportFounderNotificationCsv({...base,records:base.records.map(r=>({...r,text:'=PRIVATE',chatId:42}))},{limit:25});assert.doesNotMatch(file.content,/PRIVATE|chatId/);assert.throws(()=>exportFounderNotificationCsv({...base,retryEnabled:true},{limit:25}));
session=initial;mode='normal';view=mountFounderNotificationHistoryView({...config,enabled:true});await n('Load').fire('click');mode='pending';const exporting=n('Export').fire('click');await new Promise(resolve=>setImmediate(resolve));session={...initial,generation:3,verifiedAdmin:false};view.sync();pending();await exporting;assert.equal(saved.length,1);assert.equal(n('Export').disabled,true);view.destroy();
console.log('PASS founder notification history dashboard: page counts, filters, locale, navigation and session cleanup');

 // Verify export re-reads the exact visible page and cannot disclose stale
 // records after a change, failed read, or loss of founder authorization.
 {
  const exportedFiles=[];
  nodes.set('founderNoticeHistoryExport',new Element());
  session={...initial,generation:3};mode='normal';locale='en';
  assert.throws(()=>mountFounderNotificationHistoryView({...config,enabled:true,saveFile:undefined}),/Trusted export callback required/);
  const audit=mountFounderNotificationHistoryView({...config,enabled:true,saveFile:(filename,content)=>exportedFiles.push({filename,content})});
  assert.equal(n('Export').disabled,true);
  await n('Load').fire('click');assert.equal(n('Export').disabled,false);
  const before=calls.length;
  await n('Export').fire('click');
  assert.equal(calls.length,before+1);assert.deepEqual(calls.at(-1).filter,calls.at(-2).filter);
  assert.equal(exportedFiles.length,1);assert.match(exportedFiles[0].filename,/\.csv$/);
  // The CSV is aggregate-safe receipt metadata, not a copy of private IDs.
  assert.match(exportedFiles[0].content,/displayed_page_only,daily_report,uncertain,/);
  for(const row of rows)for(const identifier of [row.receiptId,row.eventId])assert.ok(!exportedFiles[0].content.includes(identifier));
  assert.ok(!exportedFiles[0].content.includes(founderId));
  assert.ok(!exportedFiles[0].content.includes(initial.accessToken));
  assert.equal(exportedFiles[0].content.trimEnd().split('\r\n').length,26);
  const original=rows[0].outcome;rows[0].outcome='delivered';
  await n('Export').fire('click');assert.equal(exportedFiles.length,1);
  await n('Export').fire('click');assert.equal(exportedFiles.length,2);
  rows[0].outcome=original;
  mode='fail';await n('Export').fire('click');assert.equal(exportedFiles.length,2);assert.equal(n('Export').disabled,true);
  mode='normal';await n('Load').fire('click');
  mode='pending';const exporting=n('Export').fire('click');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(n('Export').disabled,true);assert.equal(n('Kind').disabled,true);assert.equal(n('Outcome').disabled,true);
  session={...initial,generation:4,verifiedAdmin:false};audit.sync();pending();await exporting;
  assert.equal(exportedFiles.length,2);assert.equal(calls.at(-1).options.signal.aborted,true);assert.equal(n('Records').children.length,0);
  assert.equal(n('Export').disabled,true);audit.destroy();assert.equal(n('Export').events.size,0);
 }
 console.log('PASS founder CSV export: fresh unchanged page, changed evidence, failed read, session loss and handler cleanup');
