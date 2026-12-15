import assert from 'node:assert/strict';
import {startVacancySyncHistory,validateHistoryPage} from '../client/proposals/vacancy-sync-history-view.mjs';
const origin='https://fixture.invalid',owner='94000000-0000-4000-8000-000000000001',batchId='94000000-0000-4000-8000-000000000002';
const counts={'pending-review':1,duplicate:0,'conflict-review':0,'possible-duplicate-review':0,rejected:0},f={sourceId:'fixture',from:'2026-12-01',through:'2026-12-04',cursor:null,limit:25};
const page={...f,records:[{batchId,reviewDate:f.through,rowCount:1,counts,private:'SECRET'}],pageCounts:counts,nextCursor:null,scope:'committed-private-feed-batches',attemptHistoryAvailable:false,publicationEnabled:false,retryAuthorized:false};
assert.throws(()=>validateHistoryPage({...page,pageCounts:{...counts,rejected:1}},f));assert.throws(()=>validateHistoryPage({...page,sourceId:'other'},f));
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,fn){this.events[k]=fn;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'fixture.test.token'},calls=0,locale='en',hold=false,release;
const response=()=>new Response(JSON.stringify({status:'ok',page}),{headers:{'content-type':'application/json'}});
const opts={origin,root,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,fetchImpl:async(url,o)=>{calls++;assert.equal(url,origin+'/vacancy-import/sync-history');assert.deepEqual(JSON.parse(o.body),f);if(hold)return new Promise(r=>release=r);return response();}};
assert.equal(startVacancySyncHistory(opts).sync(),false);
const view=startVacancySyncHistory({...opts,enabled:true});find('button','Load history').click();assert.equal(calls,0);
const inputs=nodes().filter(n=>n.tag==='input');for(const [i,k] of ['sourceId','from','through'].entries()){inputs[i].value=f[k];inputs[i].events.input();}
find('button','Load history').click();await tick();await tick();assert.equal(calls,1);assert.ok(find('p',batchId));assert.ok(!nodes().some(n=>n.textContent.includes('SECRET')));
locale='zh';view.sync();assert.ok(find('h3','已提交的同步历史'));locale='en';view.sync();hold=true;find('button','Load history').click();await tick();session={...session,generation:2,verifiedAdmin:false};view.sync();release(response());await tick();await tick();assert.equal(root.children.length,0);view.destroy();
console.log('PASS committed synchronization dashboard: validated counts, exact filters, safe rendering, localization and session cleanup');
