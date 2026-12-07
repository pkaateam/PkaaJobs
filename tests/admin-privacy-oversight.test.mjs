import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const start=s.indexOf("function appendAdministratorAdvisoryDisclosure(parent,same,scope='overview')");
const end=s.indexOf('function administratorReportAdvice(d)',start);
assert.ok(start>=0&&end>start);
test('disclosure fails closed on stale session and never appends',()=>{
 const nodes=[];
 const fn=vm.runInNewContext(s.slice(start,end)+';appendAdministratorAdvisoryDisclosure',{document:{createElement:()=>({setAttribute(){}})},tr:(en)=>en});
 assert.equal(fn({append:n=>nodes.push(n)},()=>false),false);
 let calls=0;
 assert.equal(fn({append:n=>nodes.push(n)},()=>++calls===1),false);
 assert.equal(nodes.length,0);
 assert.equal(fn({append:n=>nodes.push(n)},()=>true),true);
 assert.match(nodes[0].textContent,/Review evidence independently/);
});
test('overview advice receives explicit aggregate projections only',()=>{
 assert.ok(s.includes('recruitmentSnapshotAdvice({companies:data.companies,verified_companies:data.verified_companies,applications:data.applications,vacancy_health:{total:data.vacancy_health.total,current_public:data.vacancy_health.current_public,pending:data.vacancy_health.pending}})'));
 assert.ok(s.includes('administratorReportAdvice({as_of:data.as_of,pending_verifications:data.pending_verifications,vacancy_health:{pending:data.vacancy_health.pending,due_expiration:data.vacancy_health.due_expiration,invalid_company:data.vacancy_health.invalid_company}})'));
 assert.doesNotMatch(s,/recruitmentSnapshotAdvice\(data\)|administratorReportAdvice\(data\)/);
});
