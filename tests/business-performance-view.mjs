import assert from 'node:assert/strict';
import {deriveFounderInsights,deriveFounderKpis} from '../client/proposals/founder-intelligence.mjs';
import {mountBusinessPerformanceView} from '../client/proposals/business-performance-view.mjs';
import {summarizeBusinessPerformance} from '../server/proposals/business-performance-report.mjs';
class Element{
 constructor(){this.value='';this.disabled=true;this.children=[];this.events=new Map();this.textContent='';}
 setAttribute(k,v){this[k]=v;}
 replaceChildren(...nodes){this.children=nodes;}
 append(...nodes){this.children.push(...nodes);}
 addEventListener(k,fn){this.events.set(k,fn);}
 removeEventListener(k,fn){if(this.events.get(k)===fn)this.events.delete(k);}
 fire(k){if(!this.disabled)return this.events.get(k)?.();}
}
const names=['Controls','Load','Status','Summary','Services','Recurring','Insights'];
const nodes=new Map(names.map(k=>['adminBusinessPerformance'+k,new Element()]));
const n=k=>nodes.get('adminBusinessPerformance'+k),document={getElementById:k=>nodes.get(k),createElement:()=>new Element()};
const id=n=>'00000000-0000-0000-0000-'+String(n).padStart(12,'0');
const quotes=[{requestId:id(2),companyId:id(3),planId:'featured-weekly',status:'quote_review'},{requestId:id(4),companyId:id(3),planId:'sponsorship-monthly',status:'cancelled'}];
const report=summarizeBusinessPerformance({quotes,reviewHeads:[{...quotes[0],decision:'eligible_for_review'}],complete:true});
const empty=summarizeBusinessPerformance({quotes:[],reviewHeads:[],complete:true});
const initial={owner:id(1),generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'};
let session=initial,locale='en',mode='normal',calls=[],pending;
const config={origin:'https://fixture.invalid',document,getSession:()=>session,getLocale:()=>locale,ensureSession:async()=>{},fetchImpl:async(url,options)=>{
 calls.push({url,options});if(mode==='pending')await new Promise(resolve=>pending=resolve);
 if(mode==='fail')throw Error('Unavailable');
 return new Response(JSON.stringify({status:'ok',report:mode==='empty'?empty:report}),{status:200,headers:{'content-type':'application/json'}});
}};
let view=mountBusinessPerformanceView(config);assert.equal(n('Load').disabled,true);view.destroy();
view=mountBusinessPerformanceView({...config,enabled:true});assert.equal(n('Load').disabled,false);assert.equal(calls.length,0);
await n('Load').fire('click');
assert.match(n('Status').children[0].textContent,/Not sales/);
assert.equal(n('Summary').children[0].children[1].textContent,'2');assert.equal(n('Summary').children[0].children[3].textContent,'1');
assert.equal(n('Services').children.length,5);assert.equal(n('Services').children[3].children[1].value,1);
assert.equal(n('Recurring').children[5].value,1);
const insights=deriveFounderInsights(report);
assert.deepEqual(insights.insights.map(x=>x.code),['further_review','cancellation_review','service_interest','review_queue_clear']);
assert.equal(insights.externalAIEnabled,false);assert.equal(insights.automatedActionsEnabled,false);
assert.equal(insights.insights.find(x=>x.code==='service_interest').count,1);
assert.deepEqual(insights.insights.find(x=>x.code==='service_interest').planIds,['featured-weekly']);
assert.equal(deriveFounderInsights(empty).insights[0].code,'no_records');
assert.throws(()=>deriveFounderInsights({...report,paymentActionsEnabled:true}));
assert.match(n('Insights').children[0].textContent,/rule-based/);
assert.match(n('Insights').children[3].children[1].textContent,/50% \(1 \/ 2\)/);
assert.ok(n('Insights').children[1].children.some(x=>x.textContent.includes('Consider further manual review')));
assert.ok(n('Insights').children[1].children.some(x=>x.textContent.includes('not sales')));
locale='zh';view.sync();assert.match(n('Summary').children[0].children[0].textContent,/报价申请/);assert.match(n('Insights').children[0].textContent,/规则分析/);
locale='km';view.sync();assert.match(n('Insights').children[0].textContent,/\p{Script=Khmer}/u);
locale='zh';view.sync();
mode='empty';await n('Load').fire('click');assert.match(n('Status').children[1].textContent,/没有报价记录/);assert.equal(n('Summary').children[0].children[1].textContent,'0');
assert.equal(n('Insights').children[1].children.length,1);
assert.match(n('Insights').children[3].children[1].textContent,/不适用/);assert.match(n('Insights').children[1].children[0].textContent,/暂无记录/);
locale='en';mode='fail';await n('Load').fire('click');assert.match(n('Status').children[0].textContent,/unavailable/);assert.equal(n('Summary').children.length,0);assert.equal(n('Insights').children.length,0);
mode='pending';const task=n('Load').fire('click');await new Promise(resolve=>setImmediate(resolve));assert.equal(n('Load').disabled,true);
session={...initial,generation:2,verifiedAdmin:false};view.sync();pending();await task;assert.equal(calls.at(-1).options.signal.aborted,true);
for(const k of ['Status','Summary','Services','Recurring','Insights'])assert.equal(n(k).children.length,0);
assert.equal(n('Load').disabled,true);view.destroy();assert.equal(n('Load').events.size,0);
console.log('PASS executive dashboard summary, service comparisons, recurring review, localization and session isolation');

const tiedQuotes=[{...quotes[0],requestId:id(5),planId:'featured-single'},quotes[0],{...quotes[1],status:'quote_review'}];
const tied=deriveFounderInsights(summarizeBusinessPerformance({quotes:tiedQuotes,reviewHeads:[],complete:true}));
assert.deepEqual(tied.insights.find(x=>x.code==='service_interest').planIds,['featured-single','featured-weekly','sponsorship-monthly']);
assert.equal(tied.insights.find(x=>x.code==='review_backlog').count,2);
console.log('PASS deterministic founder insights, tied service interest, empty evidence and protected rendering');

const indicators=deriveFounderKpis(report);
assert.deepEqual(indicators.metrics.map(x=>x.basisPoints),[5000,10000,5000,10000,0,10000]);
assert.equal(indicators.salesConversionVerified,false);assert.equal(indicators.revenueVerified,false);
assert.ok(Object.isFrozen(indicators.metrics)&&Object.isFrozen(indicators.metrics[0]));
assert.ok(deriveFounderKpis(empty).metrics.every(x=>x.basisPoints===null&&x.denominator===0));
const freeOnly=summarizeBusinessPerformance({quotes:[{...quotes[0],planId:'free-employer'}],reviewHeads:[],complete:true});
assert.deepEqual(deriveFounderKpis(freeOnly).metrics.map(x=>x.basisPoints),[0,0,null,null,null,null]);
const thirds=summarizeBusinessPerformance({quotes:tiedQuotes,reviewHeads:[],complete:true});
assert.equal(deriveFounderKpis(thirds).metrics.find(x=>x.code==='recurring_review_backlog').basisPoints,10000);
const rounding=summarizeBusinessPerformance({quotes:[...tiedQuotes.slice(0,2),{...tiedQuotes[2],status:'cancelled'}],reviewHeads:[],complete:true});
assert.equal(deriveFounderKpis(rounding).metrics[0].basisPoints,3333);
assert.throws(()=>deriveFounderKpis({...report,awaitingReview:9}));
console.log('PASS denominator-aware founder KPIs, zero populations, rounding, localization and no revenue inference');
