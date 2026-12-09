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
