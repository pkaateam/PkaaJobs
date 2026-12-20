import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisputeAdminQueueClient} from '../client/proposals/dispute-admin-queue-client.mjs';
import {startDisputeAdminQueue} from '../client/proposals/dispute-admin-queue-view.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const session={owner:id(1),generation:1,verifiedAdmin:true,accessToken:'a.b.c'},origin='https://example.test';
const payload={items:[{id:id(2),category:'vacancy_terms',status:'pending',reason:'private'}],nextCursor:null};
const response=()=>new Response(JSON.stringify(payload),{headers:{'content-type':'application/json'}});
test('client projects only allowed fields and uses same-origin GET',async()=>{const request=createDisputeAdminQueueClient({enabled:true,origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,o)=>{assert.equal(url,origin+'/administrator/disputes/queue?limit=25');assert.equal(o.mode,'same-origin');assert.equal(o.credentials,'omit');return response();}});assert.deepEqual(await request(),{items:[{id:id(2),category:'vacancy_terms',status:'pending'}],nextCursor:null});});
test('account switch discards late response',async()=>{let s=session;const request=createDisputeAdminQueueClient({enabled:true,origin,getSession:()=>s,ensureSession:async()=>{},fetchImpl:async()=>{s={...s,generation:2};return response();}});await assert.rejects(request());});
test('disabled client and malformed cursor fail closed',async()=>{await assert.rejects(createDisputeAdminQueueClient()());const request=createDisputeAdminQueueClient({enabled:true,origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async()=>new Response(JSON.stringify({...payload,nextCursor:id(9)}),{headers:{'content-type':'application/json'}})});await assert.rejects(request());});
function node(tag){return {tag,children:[],textContent:'',append(...x){this.children.push(...x);},replaceChildren(){this.children=[];},setAttribute(){},addEventListener(k,f){this[k]=f;}};}
test('view mounts explicitly, renders text and clears on logout',async()=>{let s=session;const root=node('root');const view=startDisputeAdminQueue({enabled:true,root,document:{createElement:node},origin,getSession:()=>s,ensureSession:async()=>{},fetchImpl:async()=>response()});assert.equal(root.children[0].textContent,'Recruitment disputes');await root.children[2].click();assert.ok(root.children.at(-1).children[0].textContent.includes(id(2)));s=null;view.sync();assert.equal(root.children.length,0);view.destroy();});
test('integrated queue selects only fresh rows, requires confirmation, refresh invalidates selection',async()=>{
 const root=node('root'),decisionRoot=node('root');let posts=0;
 const v=startDisputeAdminQueue({enabled:true,decisionEnabled:true,decisionRoot,root,document:{createElement:node},origin,getSession:()=>session,ensureSession:async()=>{},newId:()=>id(3),fetchImpl:async(url,o)=>{if(o.method==='GET')return response();posts++;return new Response(JSON.stringify({status:'recorded',requestId:id(3),disputeId:id(2),reviewStatus:'in_review'}),{headers:{'content-type':'application/json'}});}});
 await root.children[2].click();const stale=root.children.at(-1).children[0].children[0].click;stale();decisionRoot.children[2].click();assert.equal(posts,0);await root.children[2].click();assert.equal(decisionRoot.children.length,0);stale();assert.equal(decisionRoot.children.length,0);
 root.children.at(-1).children[0].children[0].click();decisionRoot.children[2].click();await decisionRoot.children[3].click();assert.equal(posts,1);root.children.at(-1).children[0].children[0].click();assert.match(decisionRoot.children[2].textContent,/recorded/);v.destroy();assert.equal(decisionRoot.children.length,0);
});
test('unconfirmed decision prevents refresh and further selection',async()=>{
 const root=node('root'),decisionRoot=node('root');let gets=0,posts=0;
 const v=startDisputeAdminQueue({enabled:true,decisionEnabled:true,decisionRoot,root,document:{createElement:node},origin,getSession:()=>session,ensureSession:async()=>{},newId:()=>id(3),fetchImpl:async(url,o)=>{if(o.method==='GET'){gets++;return response();}posts++;throw Error('lost');}});
 await root.children[2].click();const select=root.children.at(-1).children[0].children[0].click;select();decisionRoot.children[2].click();await decisionRoot.children[3].click();await root.children[2].click();select();assert.equal(gets,1);assert.equal(posts,1);assert.match(decisionRoot.children[2].textContent,/unconfirmed/);v.destroy();
});
test('audit queue selection is opt-in, fresh, read-only and cleared on refresh',async()=>{
 const root=node('root'),auditRoot=node('root');let hits=0;
 const v=startDisputeAdminQueue({enabled:true,auditEnabled:true,auditRoot,root,document:{createElement:node},origin,getSession:()=>session,ensureSession:async()=>{},fetchImpl:async(url,o)=>{if(o.method==='GET')return response();hits++;assert.ok(url.endsWith('/audit'));return new Response(JSON.stringify({items:[]}),{headers:{'content-type':'application/json'}});}});
 await root.children[2].click();const old=root.children.at(-1).children[0].children[0].click;old();await auditRoot.children[2].click();assert.equal(hits,1);await root.children[2].click();assert.equal(auditRoot.children.length,0);old();assert.equal(auditRoot.children.length,0);v.destroy();
});
