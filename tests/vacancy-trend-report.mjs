import assert from 'node:assert/strict';
import {summarizeImportTrends,createVacancyTrendReport} from '../server/proposals/vacancy-trend-report.mjs';
const groups=[{review_date:'2026-12-01',title:'Site Engineer',location:'Sen Sok, Phnom Penh',total:'2'},{review_date:'2026-12-03',title:'Accountant',location:'Siem Reap',total:1},{review_date:'2026-12-03',title:'Custom role',location:'Unknown',total:2}];
const input={from:'2026-12-01',through:'2026-12-04'};
const r=summarizeImportTrends(groups,input.from,input.through);
assert.equal(r.total,5);assert.deepEqual(r.series.map(x=>x.records),[2,0,3,0]);assert.equal(r.occupations['Architecture, engineering & design'],2);assert.equal(r.provinces['Phnom Penh'],2);assert.equal(r.unknownOccupation,2);assert.equal(r.unknownLocation,2);assert.equal(r.forecastAvailable,false);assert.equal(r.skillsDemandAvailable,false);assert.equal(r.publicationEnabled,false);
assert.throws(()=>summarizeImportTrends([groups[0],groups[0]],input.from,input.through));assert.throws(()=>summarizeImportTrends(groups,'2026-12-02',input.through));assert.throws(()=>summarizeImportTrends([],'2020-01-01','2026-12-04'));
const actor='94000000-0000-4000-8000-000000000001',session='94000000-0000-4000-8000-000000000002',now=()=>Date.parse('2026-12-04T00:00:00Z');let calls=[];
const client={release:async()=>{},query:async(q,p)=>{
 calls.push([q,p]);if(['begin','commit','rollback'].includes(q))return {command:q.toUpperCase()};if(q.includes('from auth.users'))return {rows:[{id:actor}]};if(q.includes('from auth.sessions'))return {rows:[{id:session}]};if(q.includes('private.is_admin()'))return {rows:[{actor,active:true,administrator:true}]};if(q.startsWith('select set_config'))return {rows:[]};if(q.startsWith('select b.review_date'))return {rows:groups};throw Error('Unexpected SQL');
}};
const deps={connect:async()=>client,now,verifyCredential:async()=>({sub:actor,session_id:session,role:'authenticated',is_anonymous:false,exp:now()/1000+3600})};
await assert.rejects(createVacancyTrendReport(deps)('token',actor,input));const report=createVacancyTrendReport({...deps,enabled:true});
await assert.rejects(report('token',actor,{...input,through:'2026-12-05'}));assert.equal(calls.length,0);assert.equal((await report('token',actor,input)).total,5);assert.deepEqual(calls.find(([q])=>q.startsWith('select b.review_date'))[1],['2026-12-01','2026-12-04']);
console.log('PASS scoped import trends, zero-record dates, geographic/occupation breakdown and no forecast claims');
