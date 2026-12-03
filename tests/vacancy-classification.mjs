import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {occupationCatalog,industryCatalog,employmentCatalog,classifyVacancyFields,summarizeTitleCoverage} from '../server/proposals/vacancy-classification.mjs';
import {createVacancyOccupationReport} from '../server/proposals/vacancy-occupation-report.mjs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
for(const [name,catalog,size] of [['occupations',occupationCatalog,34],['industries',industryCatalog,21]]){
 const actual=JSON.parse(html.match(new RegExp('const '+name+'\\s*=\\s*(\\[[\\s\\S]*?\\]);'))[1]);assert.equal(catalog.length,size);assert.deepEqual(catalog,actual.map(r=>r[0]));
 for(const [en,km] of actual){const field=name==='occupations'?'category':'industry';assert.equal(classifyVacancyFields({[field]:km})[field].value,en);}
}
assert.equal(employmentCatalog.length,6);
const a=classifyVacancyFields({title:' SITE  ENGINEER ',industry:'សំណង់',employmentType:'全职'});
assert.equal(a.category.value,'Architecture, engineering & design');assert.equal(a.industry.value,'Construction');assert.equal(a.employment.value,'Full-time');
assert.equal(classifyVacancyFields({title:'Accountant',category:'Education & training'}).category.status,'conflict');
assert.equal(classifyVacancyFields({title:'Senior Engineer'}).category.value,null);
assert.equal(classifyVacancyFields({title:'Accountant'}).industry.status,'missing');
assert.equal(classifyVacancyFields({title:'Accountant',category:'unknown'}).category.value,null);
const groups=[{title:'Accountant',total:'3'},{title:'Site Engineer',total:2},{title:'Unlisted role',total:1}];
const summary=summarizeTitleCoverage(groups);assert.equal(summary.total,6);assert.equal(summary.classified,5);assert.equal(summary.unclassified,1);assert.equal(summary.categoriesWithRecords,2);assert.equal(summary.industryCoverageAvailable,false);assert.throws(()=>summarizeTitleCoverage([groups[0],groups[0]]));
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',now=()=>Date.parse('2026-12-04T00:00:00Z');
let calls=[];
const client={release:async()=>{},query:async(q,p)=>{
 calls.push([q,p]);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config'))return {rows:[]};if(q.startsWith('select r.title'))return {rows:groups};throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600})};
await assert.rejects(createVacancyOccupationReport(deps)('token',actor));
const report=createVacancyOccupationReport({...deps,enabled:true});const result=await report('token',actor,{from:'2026-12-01'});assert.equal(result.total,6);assert.equal(result.mutated,false);assert.equal(result.publicationEnabled,false);assert.deepEqual(calls.find(([q])=>q.startsWith('select r.title'))[1],['2026-12-01',null]);
console.log('PASS occupation/industry catalog parity, exact multilingual labels, conflicts and private title coverage fixture');
