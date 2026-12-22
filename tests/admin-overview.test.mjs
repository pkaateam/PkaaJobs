import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf(" let adminOverviewRevision=0;");
const end=html.indexOf(' let adminRoleDirectoryRevision',start);
assert.ok(start>=0&&end>start);
const source=html.slice(start,end);
const fixture=()=>({as_of:'2026-12-07T00:00:00Z',accounts_with_roles:3,candidates:2,employers:1,administrators:1,moderators:0,companies:1,verified_companies:1,pending_verifications:0,applications:2,vacancy_health:{total:2,current_public:1,pending:1,expired:0,closed:0,due_expiration:0,invalid_company:0,expired_last_24h:0}});
function setup(api,admin=true){
 let handler;const out={rows:[],replaceChildren(fragment){this.rows=fragment?.rows??[];}},notice={textContent:''};
 const context={account:{user:{id:'a'}},currentUser:{id:'a'},sessionGeneration:1,adminOverviewRevision:0,hasVerifiedRole:()=>admin,el:id=>id==='adminOverviewMetrics'?out:notice,tr:en=>en,locale:'en',api,handle:(id,fn)=>{handler=fn;},document:{createElement:tag=>({tag,textContent:'',attrs:{},setAttribute(k,v){this.attrs[k]=v;}}),createDocumentFragment:()=>({rows:[],append(...nodes){this.rows.push(...nodes);}})}};
 runInNewContext(source,context);
 return {handler,out,notice,context};
}
test('valid snapshot renders all 17 metrics',async()=>{
 const s=setup(async()=>fixture());await s.handler();
 const [metrics,extras]=[s.out.rows.slice(0,17),s.out.rows.slice(17)];
 assert.deepEqual(metrics.map(r=>r.textContent),[
  'Accounts with assigned roles: 3','Candidate role assignments: 2','Employer role assignments: 1','Administrator role assignments: 1','Moderator role assignments: 0',
  'Companies: 1','Verified companies: 1','Pending verification requests: 0','Applications: 2','Total vacancies: 2','Public vacancies: 1','Pending vacancies: 1','Expired vacancies: 0','Closed vacancies: 0','Due expiration: 0','Invalid company publication: 0','Expirations in last 24 hours: 0'
 ]);
 assert.ok(metrics.every(r=>r.tag==='p'));
 assert.match(s.notice.textContent,/Snapshot:/);
 assert.ok(extras.some(r=>r.textContent==='Platform recruitment snapshot'));
 assert.ok(extras.some(r=>r.textContent==='Administrator operational report'));
 const disclosure=extras.find(r=>r.attrs['data-admin-advisory-disclosure']==='true');
 assert.equal(disclosure?.attrs['data-admin-human-review'],'required-not-confirmed');
 const controls=extras.filter(r=>r.tag==='button');
 assert.equal(controls.length,2);assert.ok(controls.every(r=>r.disabled===true));
});
test('invalid metric fails closed',async()=>{const s=setup(async()=>({...fixture(),verified_companies:2}));await s.handler();assert.equal(s.out.rows.length,0);assert.match(s.notice.textContent,/unavailable/);});
test('network failure fails closed',async()=>{const s=setup(async()=>{throw Error('network');});await s.handler();assert.equal(s.out.rows.length,0);assert.match(s.notice.textContent,/unavailable/);});
test('non-admin cannot request overview',async()=>{let calls=0;const s=setup(async()=>{calls++;},false);await assert.rejects(s.handler(),/Administrator required/);assert.equal(calls,0);});
test('stale session response cannot render metrics',async()=>{let resolve;const s=setup(()=>new Promise(r=>{resolve=r;}));const pending=s.handler();s.context.sessionGeneration++;resolve(fixture());await pending;assert.equal(s.out.rows.length,0);});
