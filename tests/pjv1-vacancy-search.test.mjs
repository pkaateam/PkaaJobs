import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
import {runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const parent=process.env.PJ_BASELINE_FILE?readFileSync(process.env.PJ_BASELINE_FILE,'utf8'):execFileSync('git',['show','9ae7a04d6aabd4ab3829135739ec1f26d8613220:index.html'],{encoding:'utf8',maxBuffer:4*1024*1024});
const span=(s,a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i);assert.ok(i>=0&&j>i);return s.slice(i,j)};
const matching=s=>span(s,'function matchingJobs(','let vacancyPage =');
const date=s=>span(s,'function sharedPublishedDate(','function sharedSalaryMatches(');
const ids=rows=>Array.from(rows,x=>x.id);
function runtime(source){
 let infoCalls=0,locale='en';
 const ctx={role:()=>null,jobTitle:j=>j.title,categoryName:j=>j.jobGroup||'Other',industryLabel:v=>v||'',normalizeDiscipline:v=>v||'',
 chinese:{Engineer:'工程师'},tr:(en,km,zh)=>locale==='km'?km:locale==='zh-Hans'?zh:en,
 jobInfo:(j,withFreshness=true)=>{infoCalls++;if(withFreshness&&j.posted)new Date(j.posted+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});return {place:[j.district,j.location].filter(Boolean).join(', '),type:j.type,exp:j.experience,salary:j.salary,industry:j.industry,workMode:j.workMode,qualification:j.qualification,level:j.level};}};
 runInNewContext(matching(source)+date(source)+'\nthis.search=matchingJobs;this.rank=rankBySkills;this.date=sharedPublishedDate;this.publicationMatches=sharedPublicationMatches;'+(source.includes('function skillMatchReason(')?'this.reason=skillMatchReason;':''),ctx);
 return {...ctx,setLocale:lang=>locale=lang,calls:()=>infoCalls,reset:()=>infoCalls=0};
}
const rows=[
 {id:1,title:'Engineer',titleKm:'វិស្វករ',company:'Synthetic One',location:'Phnom Penh',district:'Sen Sok',category:'Engineering',jobGroup:'Engineering',industry:'Construction',type:'Full-time',workMode:'On-site',level:'Junior',salary:'$450',experience:'2 Years',qualification:'Bachelor',skills:'C++ SQL',description:'Technical development',featured:true,posted:'2026-12-01'},
 {id:2,title:'Sales',company:'Synthetic Two',location:'Siem Reap',category:'Sales',jobGroup:'Sales',industry:'Retail',type:'Part-time',workMode:'Remote',level:'Entry Level',salary:'Negotiable',experience:'No Experience',skills:'សេវាកម្មអតិថិជន',description:'Customer support',posted:'2026-12-01'},
 {id:3,title:'Software developer',company:'Synthetic Three',location:'Sihanoukville',category:'Engineering',jobGroup:'Engineering',industry:'Technology',type:'Full-time',workMode:'Hybrid',salary:'$2,300',experience:'5+ Years',skills:'C# 软件开发',description:'Services',posted:'2026-12-01'},
 {id:4,title:'Unclassified',company:'Synthetic Four',location:'Phnom Penh',description:'No classification',posted:'2026-12-01'},
];
test('existing filter results and order are preserved; missing field no longer false-matches',()=>{
 const old=runtime(parent),next=runtime(html);
 for(const search of [{},{keyword:'engineer'},{keyword:'វិស្វករ'},{keyword:'工程师'},{location:'Sen Sok'},{location:'preah sihanouk'},{featuredOnly:true},{group:'Engineering'},{level:'Junior'},{type:'Part-time'},{workMode:'Hybrid'},{industry:'Retail'},{experience:'1 - 2 Years'},{qualification:'Bachelor'},{salary:'Negotiable'},{salary:'$2,000+'},{keyword:'engineer',location:'Phnom Penh',type:'Full-time'},{keyword:'!!!'}]){
  assert.deepEqual(ids(next.search(rows,search)),ids(old.search(rows,search)),JSON.stringify(search));
 }
 assert.deepEqual(ids(next.search(rows,{discipline:'Engineering'})),[1,3]);
 assert.deepEqual(ids(next.search(rows,{discipline:'Sales'})),[2]);
});
test('Cambodian location aliases work independently of interface language',()=>{
 const next=runtime(html);
 for(const lang of ['en','km','zh-Hans']){
  next.setLocale(lang);
  for(const [location,expected] of [['金边',[1,4]],['ភ្នំពេញ',[1,4]],['暹粒',[2]],['សៀមរាប',[2]],['西哈努克港',[3]],['ក្រុងព្រះសីហនុ',[3]]])assert.deepEqual(ids(next.search(rows,{location})),expected);
 }
 assert.deepEqual(ids(next.search(rows,{location:'!!!'})),[]);
});
test('advisory skill ranking reads structured skills and distinguishes C++ from C# and Chinese terms',()=>{
 const next=runtime(html);
 for(const [query,want] of [['C++',[1]],['C#',[3]],['SQL',[1]],['សេវាកម្មអតិថិជន',[2]],['软件开发',[3]],['工程师',[1]],['and the',[]]]){
  const ranked=next.rank(rows,query);
  assert.deepEqual(Array.from(ranked,x=>x.job.id),want,query);
  if(want.length){
   for(const locale of ['en','km','zh-Hans']){next.setLocale(locale);const reason=next.reason(ranked[0],ranked[0].score);assert.match(reason,/100%/);assert.match(reason,/relative relevance|ភាពពាក់ព័ន្ធ|相关度/);}
  }
 }
});
test('publication date boundaries preserved across Phnom Penh midnight, invalid dates and unknowns',()=>{
 const old=runtime(parent),next=runtime(html);
 for(const published_at of ['2026-12-01T17:00:00Z','2026-12-01T16:59:59Z',null,'invalid']){
  for(const [from,to] of [['2026-12-02','2026-12-02'],['','2026-12-01'],['2026-12-03','2026-12-01'],['','']])assert.equal(next.publicationMatches({published_at},from,to),old.publicationMatches({published_at},from,to));
 }
 assert.equal(next.date({published_at:'2026-12-01T17:00:00Z'}),'2026-12-02');
});
test('deterministic performance gate on a synthetic 10,000-vacancy catalog; report local timing without timing-sensitive assertions',()=>{
 const data=Array.from({length:10000},(_,i)=>({...rows[i%3],id:i+10}));
 const old=runtime(parent),next=runtime(html);
 for(const criteria of [{},{type:'Full-time',industry:'Construction'},{keyword:'engineer',location:'Phnom Penh'}]){
  const measure=engine=>{engine.reset();const t=performance.now();const result=engine.search(data,criteria);return {ids:ids(result),ms:performance.now()-t,calls:engine.calls()}};
  const before=measure(old),after=measure(next);
  assert.deepEqual(after.ids,before.ids);assert.ok(after.calls<before.calls);
  if(!criteria.keyword)assert.equal(after.calls,0);
  console.log(JSON.stringify({criteria,beforeMs:+before.ms.toFixed(2),afterMs:+after.ms.toFixed(2),beforeDetails:before.calls,afterDetails:after.calls,matched:after.ids.length}));
 }
});
test('no new persistent or external data flow, and release boundaries stay unchanged',()=>{
 const code=matching(html);
 assert.doesNotMatch(code,/\b(?:fetch|localStorage|sessionStorage|XMLHttpRequest|indexedDB|api)\s*[.(]/);
 const gates=s=>s.split('\n').filter(line=>/\b(?:const|let) \w*(?:Released|Enabled)\s*=\s*(?:false|true)\b/.test(line));
 assert.deepEqual(gates(html),gates(parent));
 const interfaceCode=span(html,'function renderSharedVacancyCards(','let homeSharedPage');
 assert.match(interfaceCode,/home&&!showingOnlySaved&&appliedSearch.skills/);
 assert.match(interfaceCode,/rankBySkills\(rows,appliedSearch.skills\)/);
 assert.match(interfaceCode,/reason.textContent=/);
 assert.match(interfaceCode,/row.status==='approved'&&\(!row.expires_at\|\|Date.parse\(row.expires_at\)>Date.now\(\)\)/);
 assert.match(html,/skill keywords only, not personal details/);
 assert.equal(span(html,'function submitPublishedVacancySearch(','function applyHomepageSearch('),span(parent,'function submitPublishedVacancySearch(','function applyHomepageSearch('));
});
test('the rest of the integrated host is byte-identical to accepted C16-R01',()=>{
 const boundaries=[
  ['<small id="matchHint"','</small>'],
  ['function matchingJobs(','let vacancyPage ='],
  ['function renderJobs(','// Search & Filter'],
  ['function jobInfo(','function logoTile('],
  ['function sharedPublishedDate(','function sharedPublicationMatches('],
  ['function renderSharedVacancyCards(','let homeSharedPage']
 ];
 const masked=s=>boundaries.reduce((text,[a,b])=>text.replace(span(text,a,b),a+'/* scoped change */'),s);
 const before='#workspace[data-step="2"]>:not(.jobs){display:none}',after='#workspace[data-step="2"]>:not(.jobs):not([aria-labelledby="homeSharedHeading"]){display:none}';
 assert.ok(html.includes(after));
 assert.equal(masked(html.replace(after,before)),masked(parent));
});
