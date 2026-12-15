import assert from 'node:assert/strict';
import {startVacancyMarket,validateMarketReport} from '../client/proposals/vacancy-market-view.mjs';
import {projectMarketReports} from '../server/proposals/vacancy-market-http.mjs';
import {summarizeImportTrends} from '../server/proposals/vacancy-trend-report.mjs';
const input={from:'2026-12-01',through:'2026-12-02'},origin='https://fixture.invalid',owner='94000000-0000-4000-8000-000000000001';
const trend=summarizeImportTrends([{review_date:input.from,title:'Site Engineer',location:'Phnom Penh',total:2}],input.from,input.through);
const freshness={...input,asOf:input.through,sourceId:null,closingSoonDays:7,total:3,counts:{expired:1,'permission-blocked':0,'review-rejected':0,'duplicate-or-conflict':0,'closing-soon':1,'open-date':1},scope:'private-nonrejected-import-rows',mutated:false,publicationEnabled:false};
const report=projectMarketReports(trend,freshness,input);
assert.equal(validateMarketReport(report,input).total,2);assert.throws(()=>validateMarketReport({...report,trend:{...report.trend,total:3}},input));
assert.throws(()=>validateMarketReport({...report,publicationEnabled:true},input));
class El{constructor(tag){this.tag=tag;this.children=[];this.events={};this.textContent='';this.disabled=false;}append(...x){this.children.push(...x);}replaceChildren(...x){this.children=x;}setAttribute(){}addEventListener(k,f){this.events[k]=f;}click(){if(!this.disabled)this.events.click?.();}}
const root=new El('main'),document={createElement:t=>new El(t)},nodes=(r=root)=>[r,...r.children.flatMap(nodes)],find=(tag,text)=>nodes().find(n=>n.tag===tag&&n.textContent===text),tick=()=>new Promise(r=>setImmediate(r));
let session={owner,generation:1,verifiedAdmin:true,accessToken:'synthetic.fixture.token'},locale='en',calls=0,hold=false,release;
const response=()=>new Response(JSON.stringify({status:'ok',report:{...report,private:'PRIVATE'}}),{headers:{'content-type':'application/json'}});
const options={origin,root,document,getSession:()=>session,ensureSession:async()=>{},getLocale:()=>locale,fetchImpl:async(url,opts)=>{calls++;assert.equal(url,origin+'/vacancy-import/market-intelligence');assert.deepEqual(JSON.parse(opts.body),input);assert.equal(opts.cache,'no-store');if(hold)return new Promise(r=>release=r);return response();}};
assert.equal(startVacancyMarket(options).sync(),false);
const view=startVacancyMarket({...options,enabled:true});
function setDates(){for(const [i,value] of [input.from,input.through].entries()){const field=nodes().filter(n=>n.type==='date')[i];field.value=value;field.events.change();}}
setDates();find('button','Load report').click();await tick();await tick();
assert.ok(find('h4','New import candidates: 2'));assert.ok(find('span','Phnom Penh: 2 '));assert.ok(find('span','2026-12-02: 0 '));assert.ok(!nodes().some(n=>n.textContent.includes('PRIVATE')));
locale='km';view.sync();assert.ok(find('h3','ព័ត៌មានទីផ្សារការងារ'));locale='zh';view.sync();assert.ok(find('h3','劳动力市场信息'));
locale='en';view.sync();hold=true;find('button','Load report').click();await tick();session={...session,generation:2,verifiedAdmin:false};view.sync();release(response());await tick();await tick();assert.equal(root.children.length,0);assert.equal(calls,2);view.destroy();
console.log('PASS market dashboard projection, date filters, bounded charts, locales and session cleanup');
