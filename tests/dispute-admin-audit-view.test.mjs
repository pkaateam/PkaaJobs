import test from 'node:test';
import assert from 'node:assert/strict';
import {createDisputeAdminAuditClient} from '../client/proposals/dispute-admin-audit-client.mjs';
import {startDisputeAdminAudit} from '../client/proposals/dispute-admin-audit-view.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),origin='https://example.test';
const session={owner:id(1),generation:1,verifiedAdmin:true,accessToken:'a.b.c'};
const item={requestId:id(3),priorStatus:'pending',nextStatus:'in_review',reasonCode:'review_started',createdAt:'2026-12-11T00:00:00Z'};
const response=(items=[{...item,private:'secret'}])=>new Response(JSON.stringify({items}),{headers:{'content-type':'application/json'}});
const deps={enabled:true,origin,getSession:()=>session,ensureSession:async()=>{}};
function node(tag){return {tag,children:[],textContent:'',append(...x){this.children.push(...x);},replaceChildren(){this.children=[];},setAttribute(){},addEventListener(k,f){this[k]=f;}};}
test('audit projects safe history and uses a same-origin lookup',async()=>{const request=createDisputeAdminAuditClient({...deps,fetchImpl:async(url,o)=>{assert.equal(url,origin+'/administrator/disputes/audit');assert.equal(o.mode,'same-origin');assert.deepEqual(JSON.parse(o.body),{disputeId:id(2)});return response();}});assert.deepEqual(await request({disputeId:id(2)}),[item]);});
test('disabled and malformed history denied',async()=>{await assert.rejects(createDisputeAdminAuditClient()({disputeId:id(2)}));const request=createDisputeAdminAuditClient({...deps,fetchImpl:async()=>response([item,item])});await assert.rejects(request({disputeId:id(2)}));});
test('explicit history load, multilingual display and logout clearing',async()=>{let s=session,n=0;const root=node('root');const v=startDisputeAdminAudit({...deps,root,document:{createElement:node},getLocale:()=> 'km',getSession:()=>s,fetchImpl:async()=>{n++;return response();}});v.select({id:id(2)});assert.equal(n,0);assert.match(root.children[0].textContent,/ប្រវត្តិ/);await root.children[2].click();assert.equal(n,1);assert.ok(!root.children.at(-1).children[0].textContent.includes('secret'));s=null;v.sync();assert.equal(root.children.length,0);});
test('late history from retired selection discarded',async()=>{let resolve;const root=node('root');const v=startDisputeAdminAudit({...deps,root,document:{createElement:node},fetchImpl:async()=>new Promise(r=>{resolve=r;})});v.select({id:id(2)});const old=root.children[2].click();await Promise.resolve();v.select({id:id(4)});resolve(response());await old;assert.equal(root.children[1].textContent,id(4));assert.equal(root.children.length,4);v.destroy();});
