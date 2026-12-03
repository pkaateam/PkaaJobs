import assert from 'node:assert/strict';
import {mountBusinessAdminView} from '../client/proposals/business-admin-view.mjs';
class Element {
 constructor(tag='div'){this.tag=tag;this.value='';this.disabled=true;this.children=[];this.events=new Map();this.textContent='';this.attrs={};}
 replaceChildren(){this.children=[];}
 append(...nodes){this.children.push(...nodes);}
 setAttribute(k,v){this.attrs[k]=v;}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 click(){if(!this.disabled)this.events.get('click')?.();}
}
const ids=['ServiceControls','AuditControls','ExportControls','Company','ServiceStatus','Payment','Decision','ServiceLoad','ServiceNext','ServiceRecords','AuditLoad','AuditNext','AuditRecords','ReportLoad','OverviewRecords','ReportExport','ExportStatus'].map(x=>'adminBusiness'+x);
const nodes=new Map(ids.map(id=>[id,new Element()]));
const document={getElementById:id=>nodes.get(id),createElement:tag=>new Element(tag)};
const el=id=>nodes.get('adminBusiness'+id);
const owner='00000000-0000-0000-0000-000000000001';
let session={owner,generation:1,verifiedAdmin:true},locale='en',pending=[],calls=[],downloads=[];
const options={document,getSession:()=>session,getLocale:()=>locale,request:(kind,filter,signal)=>{calls.push({kind,filter,signal});return new Promise(resolve=>pending.push(resolve));},saveFile:(filename,content)=>downloads.push({filename,content})};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
let view=mountBusinessAdminView(options);assert.equal(el('ServiceLoad').disabled,true);el('ServiceLoad').click();assert.equal(calls.length,0);view.destroy();
view=mountBusinessAdminView({...options,enabled:true});
assert.equal(el('ServiceLoad').disabled,false);assert.equal(el('ServiceNext').disabled,true);
el('Company').value=owner;el('ServiceStatus').value='quote_review';el('ServiceLoad').click();
assert.equal(el('ServiceLoad').disabled,true);assert.deepEqual(calls.at(-1).filter,{companyId:owner,status:'quote_review'});
const cursor={id:owner,created_at:'2026-12-03T11:00:00.000000Z'};
pending.shift()({records:[{requestId:'<img onerror=alert(1)>',companyId:owner,private:'secret'}],nextCursor:cursor,paymentActionsEnabled:false});await tick();
assert.equal(el('ServiceNext').disabled,false);assert.equal(el('ServiceRecords').children[1].tag,'dl');assert.equal(el('ServiceRecords').children[1].children[1].textContent,'<img onerror=alert(1)>');assert.ok(!JSON.stringify(el('ServiceRecords')).includes('secret'));
el('ServiceNext').click();assert.deepEqual(calls.at(-1).filter,{companyId:owner,status:'quote_review',cursor});pending.shift()({records:[],nextCursor:null,paymentActionsEnabled:false});await tick();
locale='km';view.sync();assert.match(el('ServiceRecords').children[0].textContent,/មិនមាន/);
el('ReportExport').click();session={...session,generation:2};view.sync();pending.shift()({filename:'pkaajobs-business-review.csv',content:'stale'});await tick();assert.equal(downloads.length,0);assert.equal(el('Company').value,'');assert.equal(el('ServiceRecords').children.length,0);
el('ReportExport').click();pending.shift()({filename:'pkaajobs-business-review.csv',content:'fixture'});await tick();assert.equal(downloads.length,1);
session={...session,verifiedAdmin:false};view.sync();assert.equal(el('ReportExport').disabled,true);assert.equal(el('ExportStatus').children.length,0);
view.destroy();assert.equal(el('ServiceLoad').events.size,0);
console.log('PASS business admin DOM binding, text-only rendering, filters, paging, locale update and session cleanup');
