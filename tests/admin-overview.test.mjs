import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=html.indexOf("handle('adminOverviewRefresh'");
const end=html.indexOf(' let adminRoleDirectoryRevision',start);
assert.ok(start>=0&&end>start);
const adviceStart=html.indexOf('function administratorReportAdvice(d)');
assert.ok(adviceStart>=0 && adviceStart<start);
const source=html.slice(adviceStart,end);
const fixture=()=>({as_of:'2026-12-07T00:00:00Z',accounts_with_roles:3,candidates:2,employers:1,administrators:1,moderators:0,companies:1,verified_companies:1,pending_verifications:0,applications:2,vacancy_health:{total:2,current_public:1,pending:1,expired:0,closed:0,due_expiration:0,invalid_company:0,expired_last_24h:0}});
function setup(api,admin=true){
 let handler;const out={rows:[],replaceChildren(fragment){this.rows=fragment?.rows??[];}},notice={textContent:''};
 const context={account:{user:{id:'a'}},currentUser:{id:'a'},sessionGeneration:1,adminOverviewRevision:0,hasVerifiedRole:()=>admin,el:id=>id==='adminOverviewMetrics'?out:notice,tr:en=>en,locale:'en',api,handle:(id,fn)=>{handler=fn;},document:{createElement:()=>({textContent:''}),createDocumentFragment:()=>({rows:[],append(p){this.rows.push(p);}})}};
 // Isolate advisory controls from the metric renderer. Keep the session checks.
 for(const name of ['appendAdministratorAdvisoryDisclosure','appendAdminAdvisoryAcknowledgment','appendAdminAdvisoryAuditReport']){
   context[name]=(_,same)=>same();
 }
 runInNewContext(source,context);
 return {handler,out,notice,context};
}
test('valid snapshot renders all 17 metrics',async()=>{const s=setup(async()=>fixture());await s.handler();assert.equal(s.out.rows.findIndex(row=>row.textContent==="Platform recruitment snapshot"),17);assert.match(s.notice.textContent,/Snapshot:/);});
test('invalid metric fails closed',async()=>{const s=setup(async()=>({...fixture(),verified_companies:2}));await s.handler();assert.equal(s.out.rows.length,0);assert.match(s.notice.textContent,/unavailable/);});
test('network failure fails closed',async()=>{const s=setup(async()=>{throw Error('network');});await s.handler();assert.equal(s.out.rows.length,0);assert.match(s.notice.textContent,/unavailable/);});
test('non-admin cannot request overview',async()=>{let calls=0;const s=setup(async()=>{calls++;},false);await assert.rejects(s.handler(),/Administrator required/);assert.equal(calls,0);});
test('stale session response cannot render metrics',async()=>{let resolve;const s=setup(()=>new Promise(r=>{resolve=r;}));const pending=s.handler();s.context.sessionGeneration++;resolve(fixture());await pending;assert.equal(s.out.rows.length,0);});
