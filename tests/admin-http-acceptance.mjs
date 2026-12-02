// Explicit opt-in, read-only administrator HTTP acceptance.
// No real accounts, individual records, privileged API keys or data mutations.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const roles=['admin','candidate','employer'];
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const counts=(d,keys)=>keys.every(k=>count(d[k]));
const health=['total','current_public','pending','expired','closed','due_expiration','invalid_company','expired_last_24h'];
const validHealth=d=>d&&counts(d,health)&&health.filter(k=>k!=='expired_last_24h').every(k=>d[k]<=d.total);
const windows=['last_24h','last_7d','last_30d'];
const validWindow=d=>d&&counts(d,windows)&&d.last_24h<=d.last_7d&&d.last_7d<=d.last_30d;
const sources=['vacancy','company_review','company_revocation','account_role'];
const checks={
 admin_control_overview:d=>counts(d,['accounts_with_roles','candidates','employers','administrators','moderators','companies','verified_companies'])&&d.verified_companies<=d.companies&&['candidates','employers','administrators','moderators'].every(k=>d[k]<=d.accounts_with_roles)&&validHealth(d.vacancy_health),
 admin_vacancy_health:validHealth,
 admin_audit_integrity_health:d=>counts(d,['live_events','retained_events','missing_evidence','retained_without_source','metadata_mismatch'])&&d.missing_evidence<=d.live_events&&d.retained_without_source<=d.retained_events&&d.live_events-d.missing_evidence===d.retained_events-d.retained_without_source&&d.metadata_mismatch<=d.live_events-d.missing_evidence,
 admin_audit_activity_summary:d=>d.sources&&Object.keys(d.sources).length===4&&sources.every(k=>validWindow(d.sources[k]))&&validWindow(d.total)&&windows.every(k=>sources.reduce((n,s)=>n+d.sources[s][k],0)===d.total[k]),
 admin_security_incident_summary:d=>counts(d,['total','open','investigating','resolved','active_critical','active_high','created_24h'])&&d.open+d.investigating+d.resolved===d.total&&d.active_critical+d.active_high<=d.open+d.investigating&&d.created_24h<=d.total
};
async function run(request,tokens,ids){
 const seen=new Set();
 for(const role of roles){
  const response=await request('/auth/v1/user',tokens[role]);
  assert.equal(response.status,200,role+' synthetic identity verification failed');
  const u=await response.json();
  assert.ok(uuid.test(u?.id||'')&&u.id===ids[role]&&u.is_anonymous===false&&typeof u.email==='string'&&new RegExp('^pkaajobs-admin-test-'+role+'-[a-z0-9-]+@example\\.invalid$','i').test(u.email),role+' identity is not a designated synthetic account');
  assert.ok(!seen.has(u.id),'Fixture identities must be distinct');
  seen.add(u.id);
  const roleResponse=await request('/rest/v1/user_roles?select=role&user_id=eq.'+encodeURIComponent(u.id)+'&limit=5',tokens[role]);
  assert.equal(roleResponse.status,200,role+' role preflight failed');
  const roleRows=await roleResponse.json();
  assert.ok(Array.isArray(roleRows)&&roleRows.length===1&&roleRows[0]?.role===role,role+' fixture must have exactly the designated database role');
 }
 for(const [name,validate] of Object.entries(checks)){
  const path='/rest/v1/rpc/'+name;
  const res=await request(path,tokens.admin,'POST',{});
  assert.equal(res.status,200,name+' administrator read failed');
  const d=await res.json();
  assert.ok(d&&typeof d.as_of==='string'&&Number.isFinite(Date.parse(d.as_of))&&validate(d),name+' aggregate response invalid');
  for(const role of ['candidate','employer','anonymous']){
   const denied=await request(path,tokens[role]??null,'POST',{});
   assert.ok([401,403].includes(denied.status),name+' '+role+' expected denial; HTTP '+denied.status);
  }
  console.log('PASS '+name+' admin read and three negative roles');
 }
}
// Random non-existent identifiers constrain acceptance to empty, synthetic
// lookups. A filter failure must fail the test without logging returned rows.
async function runAudit(request,tokens,syntheticId){
 const base={p_source:'account_role',p_action:null,p_actor:null,p_subject:syntheticId,p_from:null,p_to:null};
 const cases=[
  ['admin_integrated_audit',{...base,p_before_time:null,p_before_source:null,p_before_id:null},d=>Array.isArray(d)&&d.length===0],
  ['admin_audit_evidence_page',{p_source:'account_role',p_state:null,p_event:syntheticId,p_after_source:null,p_after_id:null},d=>Array.isArray(d)&&d.length===0],
  ['admin_integrated_audit_export',base,d=>d?.status==='complete'&&typeof d.as_of==='string'&&Number.isFinite(Date.parse(d.as_of))&&Array.isArray(d.rows)&&d.rows.length===0]
 ];
 for(const [name,body,validate] of cases){
  const path='/rest/v1/rpc/'+name;
  const res=await request(path,tokens.admin,'POST',body);
  assert.equal(res.status,200,name+' administrator filtered read failed');
  assert.ok(validate(await res.json()),name+' unexpected filtered response; do not log records');
  for(const role of ['candidate','employer','anonymous']){
   const denied=await request(path,tokens[role]??null,'POST',body);
   assert.ok([401,403].includes(denied.status),name+' '+role+' expected denial; HTTP '+denied.status);
  }
  console.log('PASS '+name+' synthetic filter and three negative roles');
 }
}
// Only inspect designated synthetic role rows, never enumerate real users.
// RLS may deny access with HTTP 403 or a filtered empty successful response.
async function runRoleDirectory(request,tokens,ids){
 for(const target of roles){
  const path='/rest/v1/user_roles?select=user_id,role&user_id=eq.'+ids[target]+'&limit=5';
  for(const viewer of [...roles,'anonymous']){
   const res=await request(path,tokens[viewer]??null);
   if(viewer==='admin'||viewer===target){
    assert.equal(res.status,200,'Role directory allowed request failed');
    const rows=await res.json();
    assert.ok(Array.isArray(rows)&&rows.length===1&&rows[0]?.user_id===ids[target]&&rows[0]?.role===target,'Unexpected synthetic role directory response');
   }else if(res.status===200){
    assert.ok(Array.isArray(await res.clone().json())&&(await res.json()).length===0,'Cross-account role row exposed');
   }else assert.ok([401,403].includes(res.status),'Unexpected role directory denial status');
  }
 }
 console.log('PASS synthetic role directory visibility matrix (12 outcomes)');
}
// Zero-row probes verify REST relation admission without retrieving records.
// Successful authenticated empty responses do NOT establish populated RLS
// isolation. That remains a separate synthetic-record acceptance requirement.
const sensitiveRelations=['account_role_events','audit_evidence_register','company_verification_events','job_review_events','security_incident_events','security_incidents','employer_verifications'];
async function runSensitiveAdmission(request,tokens){
 for(const table of sensitiveRelations){
  const path='/rest/v1/'+table+'?select=*&limit=0';
  for(const viewer of [...roles,'anonymous']){
   const res=await request(path,tokens[viewer]??null);
   if(viewer==='anonymous'){
    assert.ok([401,403].includes(res.status),table+' anonymous relation access must be denied');
   }else{
    assert.equal(res.status,200,table+' authenticated relation admission failed');
    const rows=await res.json();
    assert.ok(Array.isArray(rows)&&rows.length===0,table+' zero-row probe returned records or invalid shape');
   }
  }
 }
 console.log('PASS sensitive relation REST admission (28 zero-row outcomes; not populated RLS acceptance)');
}
const fixtureIds=Object.fromEntries(roles.map((r,i)=>[r,'10000000-0000-4000-8000-00000000000'+(i+1)]));
const zero=keys=>Object.fromEntries(keys.map(k=>[k,0]));
async function selfTest(){
 const snapshots={
 admin_control_overview:{...zero(['accounts_with_roles','candidates','employers','administrators','moderators','companies','verified_companies']),vacancy_health:zero(health)},
 admin_vacancy_health:zero(health),
 admin_audit_integrity_health:zero(['live_events','retained_events','missing_evidence','retained_without_source','metadata_mismatch']),
 admin_audit_activity_summary:{sources:Object.fromEntries(sources.map(s=>[s,zero(windows)])),total:zero(windows)},
 admin_security_incident_summary:zero(['total','open','investigating','resolved','active_critical','active_high','created_24h'])
 };
 const tokens=Object.fromEntries(roles.map(r=>[r,r+'-fixture']));
 let bypass=false,wrongIdentity=false,wrongRole=false,invalidShape=false,calls=0;
 const mock=async(path,token,method='GET',body)=>{
  if(path==='/auth/v1/user'){
   const role=roles.find(r=>tokens[r]===token);
   return Response.json({id:fixtureIds[role],is_anonymous:false,email:wrongIdentity?'real@example.invalid':'pkaajobs-admin-test-'+role+'-fixture@example.invalid'});
  }
  if(path.startsWith('/rest/v1/user_roles?')){
   const role=roles.find(r=>tokens[r]===token);
   assert.equal(method,'GET');
   assert.equal(path,'/rest/v1/user_roles?select=role&user_id=eq.'+fixtureIds[role]+'&limit=5');
   return Response.json(wrongRole&&role==='candidate'?[{role:'candidate'},{role:'admin'}]:[{role}]);
  }
  calls++;
  assert.equal(method,'POST');assert.deepEqual(body,{});
  const name=path.split('/').at(-1);
  if(token!==tokens.admin&&!bypass)return new Response(null,{status:403});
  return Response.json({as_of:invalidShape?'invalid':'2026-12-03T00:00:00Z',...snapshots[name]});
 };
 await run(mock,tokens,fixtureIds);
 assert.equal(calls,20);
 bypass=true;await assert.rejects(run(mock,tokens,fixtureIds),/expected denial/);bypass=false;
 invalidShape=true;await assert.rejects(run(mock,tokens,fixtureIds),/aggregate response invalid/);invalidShape=false;
 wrongIdentity=true;const before=calls;await assert.rejects(run(mock,tokens,fixtureIds),/designated synthetic account/);assert.equal(calls,before);
 wrongIdentity=false;wrongRole=true;
 await assert.rejects(run(mock,tokens,fixtureIds),/exactly the designated database role/);
 assert.equal(calls,before,'Incorrect database role must prevent aggregate requests');
 const syntheticId='70000000-0000-4000-8000-000000000001';
 let auditCalls=0,auditBypass=false,auditFilterFailure=false;
 const auditMock=async(path,token,method,body)=>{
  auditCalls++;
  assert.equal(method,'POST');
  const name=path.split('/').at(-1);
  assert.equal(body.p_source,'account_role');
  assert.equal(body.p_event??body.p_subject,syntheticId);
  if(token!==tokens.admin&&!auditBypass)return new Response(null,{status:403});
  const rows=auditFilterFailure?[{fixture:true}]:[];
  return Response.json(name==='admin_integrated_audit_export'?{status:'complete',as_of:'2026-12-03T00:00:00Z',rows}:rows);
 };
 await runAudit(auditMock,tokens,syntheticId);
 assert.equal(auditCalls,12);
 auditBypass=true;await assert.rejects(runAudit(auditMock,tokens,syntheticId),/expected denial/);auditBypass=false;
 auditFilterFailure=true;await assert.rejects(runAudit(auditMock,tokens,syntheticId),/unexpected filtered response/);
 let directoryCalls=0,directoryBypass=false;
 const directoryMock=async(path,token)=>{
  directoryCalls++;
  const target=roles.find(r=>path.includes('user_id=eq.'+fixtureIds[r]+'&'));
  const viewer=roles.find(r=>tokens[r]===token);
  assert.ok(target,'Synthetic target required');
  if(viewer==='admin'||viewer===target||directoryBypass)return Response.json([{user_id:fixtureIds[target],role:target}]);
  if(!viewer)return new Response(null,{status:403});
  return Response.json([]);
 };
 await runRoleDirectory(directoryMock,tokens,fixtureIds);
 assert.equal(directoryCalls,12);
 directoryBypass=true;await assert.rejects(runRoleDirectory(directoryMock,tokens,fixtureIds),/Cross-account role row exposed/);
 let sensitiveCalls=0,sensitiveBypass=false,sensitiveUnexpectedRows=false;
 const sensitiveMock=async(path,token,method='GET')=>{
  sensitiveCalls++;
  assert.equal(method,'GET');
  assert.ok(sensitiveRelations.some(t=>path==='/rest/v1/'+t+'?select=*&limit=0'),'Only zero-row sensitive probes permitted');
  if(!token&&!sensitiveBypass)return new Response(null,{status:403});
  return Response.json(sensitiveUnexpectedRows?[{fixture:true}]:[]);
 };
 await runSensitiveAdmission(sensitiveMock,tokens);
 assert.equal(sensitiveCalls,28);
 sensitiveBypass=true;await assert.rejects(runSensitiveAdmission(sensitiveMock,tokens),/anonymous relation access must be denied/);sensitiveBypass=false;
 sensitiveUnexpectedRows=true;await assert.rejects(runSensitiveAdmission(sensitiveMock,tokens),/zero-row probe returned records/);
 console.log('PASS mock administrator acceptance and negative-path detection; no network');
}
if(process.argv.includes('--self-test'))await selfTest();
else{
 assert.equal(process.env.PK_ADMIN_TEST_OPT_IN,'dedicated-test-accounts-only','Explicit synthetic test opt-in required');
 const origin=new URL(process.env.PK_TEST_SUPABASE_URL||'');
 assert.ok(origin.protocol==='https:'&&/^[a-z0-9]+\.supabase\.co$/.test(origin.hostname)&&origin.href===origin.origin+'/','Use project origin only');
 const key=process.env.PK_TEST_PUBLISHABLE_KEY||'';
 assert.ok(key.startsWith('sb_publishable_')||(()=>{try{return JSON.parse(Buffer.from(key.split('.')[1],'base64url')).role==='anon';}catch{return false;}})(),'Publishable key required');
 const tokens=Object.fromEntries(roles.map(r=>[r,process.env['PK_ADMIN_TEST_'+r.toUpperCase()+'_TOKEN']||'']));
 const ids=Object.fromEntries(roles.map(r=>[r,process.env['PK_ADMIN_TEST_'+r.toUpperCase()+'_ID']||'']));
 assert.ok(roles.every(r=>tokens[r]&&uuid.test(ids[r]))&&new Set(Object.values(tokens)).size===3,'Three designated synthetic identities required');
 const request=(path,token,method='GET',body)=>fetch(origin.origin+path,{method,headers:{apikey:key,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
 await run(request,tokens,ids);
 await runAudit(request,tokens,randomUUID());
 await runRoleDirectory(request,tokens,ids);
 await runSensitiveAdmission(request,tokens);
}
