import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf('async function loadAdminRoleDirectory('),end=html.indexOf(' let adminRoleTargetRevision',start);
assert.ok(start>=0&&end>start);
const source=html.slice(start,end);
const id=n=>'aaaaaaaa-aaaa-aaaa-aaaa-'+String(n).padStart(12,'0');
const row=n=>({id:id(n),user_id:id(99),role:'candidate',created_at:'2026-12-07T00:00:00Z'});
function setup(rows,admin=true){
 const node=()=>({children:[],append(...x){this.children.push(...x);},replaceChildren(){this.children=[];}});
 const out=node();let calls=0;
 const context={account:{user:{id:id(99)}},currentUser:{id:id(99)},sessionGeneration:1,adminRoleDirectoryRevision:0,hasVerifiedRole:()=>admin,el:()=>out,tr:en=>en,locale:'en',api:async()=>{calls++;return rows;},document:{createElement:node}};
 const load=runInNewContext(source+'\nloadAdminRoleDirectory',context);
 return {load,out,calls:()=>calls};
}
test('ordered directory page renders',async()=>{const s=setup([row(1),row(2)]);await s.load('candidate','',[null]);assert.equal(s.out.children.length,2);});
test('unordered page is rejected',async()=>{const s=setup([row(2),row(1)]);await assert.rejects(s.load('','',[null]),/Invalid role directory response/);assert.equal(s.out.children.length,0);});
test('case variant duplicate is rejected',async()=>{const s=setup([row(1),{...row(1),id:id(1).toUpperCase()}]);await assert.rejects(s.load('','',[null]),/Invalid role directory response/);});
test('unauthorized directory request is blocked',async()=>{const s=setup([],false);await assert.rejects(s.load('','',[null]),/Administrator required/);assert.equal(s.calls(),0);});
