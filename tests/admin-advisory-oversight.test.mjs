import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=s.indexOf('function appendAdministratorAdvisoryDisclosure'),end=s.indexOf('function administratorReportAdvice',start);
assert.ok(start>=0&&end>start);
function fixture(lang=0){
 const nodes=[],attrs={};
 const document={createElement(tag){assert.equal(tag,'p');return {setAttribute(k,v){attrs[k]=v;},textContent:''};}};
 const append=vm.runInNewContext(s.slice(start,end)+';appendAdministratorAdvisoryDisclosure',{document,tr:(...args)=>args[lang]});
 return {append,nodes,attrs,parent:{append(n){nodes.push(n);}}};
}
test('valid session renders text disclosure',()=>{const f=fixture();assert.equal(f.append(f.parent,()=>true),true);assert.match(f.nodes[0].textContent,/Rule-based advisory only/);assert.match(f.nodes[0].textContent,/Review evidence independently/);assert.equal(f.attrs['data-admin-advisory-disclosure'],'true');});
test('unauthorized session renders nothing',()=>{const f=fixture();assert.equal(f.append(f.parent,()=>false),false);assert.equal(f.nodes.length,0);});
test('stale session before append renders nothing',()=>{const f=fixture();let n=0;assert.equal(f.append(f.parent,()=>++n===1),false);assert.equal(f.nodes.length,0);});
test('missing guard fails closed',()=>{const f=fixture();assert.equal(f.append(f.parent,null),false);assert.equal(f.nodes.length,0);});
test('three languages available',()=>{for(const lang of [0,1,2]){const f=fixture(lang);assert.equal(f.append(f.parent,()=>true),true);assert.ok(f.nodes[0].textContent.length>20);}});
test('all four integration points retain guard',()=>{for(const anchor of ['card.append(advisory);','card.append(qualityNote);','out.append(advice);','fragment.append(reportNote);']){const i=s.indexOf(anchor);assert.ok(i>=0);assert.match(s.slice(i,i+150),/if\(!appendAdministratorAdvisoryDisclosure\(\w+,same(?:,'(?:company|vacancy|security)')?\)\)return;/);}});

test('render evidence uses fixed scopes and never claims completed human review',()=>{for(const scope of ['overview','company','vacancy','security']){const f=fixture();assert.equal(f.append(f.parent,()=>true,scope),true);assert.equal(f.attrs['data-admin-advisory-scope'],scope);assert.equal(f.attrs['data-admin-advisory-event'],'disclosure-rendered');assert.equal(f.attrs['data-admin-human-review'],'required-not-confirmed');}const f=fixture();assert.equal(f.append(f.parent,()=>true,'private@example.invalid'),false);assert.equal(f.nodes.length,0);assert.deepEqual(f.attrs,{});});
