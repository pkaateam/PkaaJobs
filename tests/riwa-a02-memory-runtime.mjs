import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
assert.equal(typeof global.gc,'function','Run with --expose-gc');
const baseline='465e3c6f281fbccf5c891dd8fc1d3fe5249d7364';
function load(html){
 const a=html.indexOf(' function explicitSkillCoverage('), b=html.indexOf('\n function ',html.indexOf(' function rankPublishedSkills(',a)+2);
 const i=html.indexOf('function vacancyPublicationKey('),j=html.indexOf('function vacancyAfter(',i);
 assert.ok(a>=0&&b>a&&i>=0&&j>i);
 return Function(html.slice(i,j)+html.slice(a,b)+'\n;return rankPublishedSkills')();
}
const original=load(execFileSync('git',['show',baseline+':index.html'],{encoding:'utf8',maxBuffer:4000000}));
const optimized=load(readFileSync('index.html','utf8'));
const now=Date.parse('2026-12-17T00:00:00Z');
const rows=n=>Array.from({length:n},(_,i)=>({cloudId:String(i).padStart(5,'0'),approved:true,status:'approved',expires_at:null,location:'Phnom Penh',skills:['autocad','Revit','Excel','结构分析','ការគ្រប់គ្រងគម្រោង'][i%5]}));
const heap=()=>process.memoryUsage().heapUsed;
const collect=()=>{global.gc();global.gc();return heap()};
function measure(fn,data,count){
 for(let i=0;i<10;i++)fn('AutoCAD Excel',data,now);
 const before=collect();let peak=before;
 for(let i=0;i<count;i++){const result=fn(i%2?'Revit':'AutoCAD Excel',data,now);assert.equal(result.scanned,data.length);assert.ok(result.items.length);assert.ok(result.items.every(x=>x.coverage.matched.every(skill=>(i%2?['revit']:['autocad','excel']).includes(skill))));peak=Math.max(peak,heap());}
 const after=collect();return {requests:count,before,peakSampled:peak,after,retainedDelta:after-before,peakDelta:peak-before};
}
for(const n of [100,500,1000]){
 const data=rows(n);
 for(const cv of ['AutoCAD Excel','Revit','结构分析','ការគ្រប់គ្រងគម្រោង']){const result=optimized(cv,data,now);assert.equal(result.scanned,n);assert.ok(result.items.length);assert.deepEqual(result,original(cv,data,now));}
 const invalid={...data[0],cloudId:'missing-expiry'};delete invalid.expires_at;
 for(const fn of [original,optimized])assert.equal(fn('AutoCAD',[invalid],now).scanned,0);
 const count=n===100?1000:100;
 const samples={baseline:[],optimized:[]};
 for(let round=0;round<4;round++){
  for(const key of round%2?['optimized','baseline']:['baseline','optimized']){
   samples[key].push(measure(key==='baseline'?original:optimized,data,count));
  }
 }
 const median=values=>{const sorted=[...values].sort((a,b)=>a-b);return (sorted[1]+sorted[2])/2};
 const summarize=values=>({peakDelta:median(values.map(v=>v.peakDelta)),retainedDelta:median(values.map(v=>v.retainedDelta))});
 const summary={baseline:summarize(samples.baseline),optimized:summarize(samples.optimized)};
 // Provisional regression budgets: tolerate GC sampling noise, not sustained growth.
 const limits={peakDelta:Math.max(0,summary.baseline.peakDelta)*1.25+2*1024*1024,retainedDelta:Math.max(0,summary.baseline.retainedDelta)+256*1024};
 const passed=summary.optimized.peakDelta<=limits.peakDelta&&summary.optimized.retainedDelta<=limits.retainedDelta;
 console.log(JSON.stringify({vacancies:n,samples,summary,limits,passed,thresholdStatus:'provisional regression guard'}));
 assert.ok(passed,'Memory regression budget exceeded for '+n+' vacancies');
}
