import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {administratorAdvice} from '../server/admin-advisor.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('index.html'),sql=read('database/review/admin-advisory-audit.sql'),record=read('database/review/admin-advisory-final-acceptance.md');
test('integrated advisory boundary retains rule-based advice and no decision evidence',()=>{
 const result=administratorAdvice({identity:{rolesVerified:true,roles:['admin']},overview:{pending_verifications:1,vacancy_health:{pending:2}},incidents:{open:1,active_critical:0}});
 assert.equal(result.mode,'rule-based-advisory');assert.equal(result.humanReviewRequired,true);
 assert.deepEqual(Object.keys(result).sort(),['humanReviewRequired','mode','recommendations']);
 assert.ok(result.recommendations.every(x=>Object.keys(x).sort().join(',')==='code,count,priority'));
 assert.match(html,/data-admin-human-review','required-not-confirmed'/);
 assert.match(html,/Counts are acknowledgment requests, not proof of human review/);
});
test('integrated review package stays inactive and scoped',()=>{
 assert.match(html,/const adminAdvisoryAuditReleased=false;/);
 assert.match(sql,/\nrollback;\s*$/);
 const endpoints=[...sql.matchAll(/create function public\.(\w+)\(/g)].map(x=>x[1]).sort();
 assert.deepEqual(endpoints,['admin_advisory_acknowledgment_summary','record_admin_advisory_acknowledgment']);
 assert.doesNotMatch(sql,/cron\.schedule|create function public\.purge_|grant execute on function private\.purge_/i);
 assert.match(record,/actual hosted roles and sessions unverified/);
 assert.match(record,/full MDM certification remains open/);
 assert.match(record,/No release authorization/);
});
