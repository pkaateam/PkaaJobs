import test from 'node:test';
import assert from 'node:assert/strict';
import {administratorAdvice} from '../server/admin-advisor.mjs';
const fixture=()=>({identity:{rolesVerified:true,roles:['admin']},overview:{pending_verifications:2,vacancy_health:{pending:3}},incidents:{open:4,active_critical:1}});
test('prioritizes incidents and requires human review',()=>{const r=administratorAdvice(fixture());assert.equal(r.humanReviewRequired,true);assert.deepEqual(r.recommendations.map(x=>x.code),['REVIEW_CRITICAL_INCIDENTS','REVIEW_OPEN_INCIDENTS','REVIEW_COMPANY_QUEUE','REVIEW_VACANCY_QUEUE']);});
test('rejects unverified roles',()=>{const f=fixture();f.identity.rolesVerified=false;assert.throws(()=>administratorAdvice(f),/authorization/);});
test('rejects nonadmin',()=>{const f=fixture();f.identity.roles=['candidate'];assert.throws(()=>administratorAdvice(f),/authorization/);});
test('rejects malformed counts',()=>{for(const v of [-1,NaN,1.5,'2',undefined]){const f=fixture();f.incidents.open=v;assert.throws(()=>administratorAdvice(f),/Invalid advisory/);}});
test('zero queues produce no recommendations',()=>{const f=fixture();f.overview={pending_verifications:0,vacancy_health:{pending:0}};f.incidents={open:0,active_critical:0};assert.deepEqual(administratorAdvice(f).recommendations,[]);});
test('personal fields never appear in output',()=>{const f=fixture();f.identity.email='private@example.invalid';f.overview.notes='private note';assert.doesNotMatch(JSON.stringify(administratorAdvice(f)),/private/);});

import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const slice=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i);assert.ok(i>=0&&j>i);return html.slice(i,j);};
test('native advisor uses identical engine and mounts in administrator overview',()=>{
 assert.ok(html.includes(administratorAdvice.toString()));
 assert.match(slice("handle('adminOverviewRefresh'","let adminRoleDirectoryRevision"),/mountNativeAdvisor\(fragment,same,/);
});
for(const mode of ['normal','revoked','invalid','empty','denied']){
 test('native manual review '+mode,async()=>{
  let allowed=mode!=='denied',calls=0;
  const node=()=>({children:[],isConnected:true,setAttribute(){},append(...items){this.children.push(...items)},replaceChildren(){this.children=[];this.textContent=''}});
  const ctx={document:{createElement:node},tr:x=>x,currentUser:{rolesVerified:true,verifiedRoles:['admin']},hasVerifiedRole:r=>allowed&&r==='admin',api:async(path,method)=>{
    calls++;assert.equal(path,'/rest/v1/rpc/admin_security_incident_summary');assert.equal(method,'POST');
    if(mode==='revoked')allowed=false;
    const open=mode==='empty'?0:2;
    return {total:open,open,investigating:0,resolved:0,active_critical:mode==='invalid'?-1:open,active_high:0,created_24h:0};
  }};
  runInNewContext(slice(' function appendAdministratorAdvisoryDisclosure',' function administratorReportAdvice')+slice(' function securityRiskAdvice',' let adminIncidentSummaryRevision'),ctx);
  const root=node();
  ctx.mountNativeAdvisor(root,()=>allowed,{pending_verifications:0,vacancy_health:{pending:0}});
  const [button,out]=root.children;
  await Promise.all([button.onclick(),button.onclick()]);
  assert.equal(calls,mode==='denied'?0:1);
  if(mode==='denied'||mode==='revoked')assert.equal(out.children.length,0);
  if(mode==='invalid')assert.equal(out.textContent,'Priorities unavailable');
  if(mode==='normal'||mode==='empty'){
   assert.match(out.children[0].textContent,/Review evidence independently/);
   assert.equal(out.children[1].textContent,mode==='normal'?'Critical incidents · 2':'No pending reviews');
   assert.equal(button.disabled,false);
  }
 });
}
