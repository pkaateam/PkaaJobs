import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const json=path=>JSON.parse(read(path));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
test('C18 preserves every host byte outside the exact C17 tracker and lifecycle span',()=>{
 const s=read('index.html'),a=s.indexOf(' async function openApplicationHistory('),b=s.indexOf(" handle('cloudHistory',()=>openApplicationHistory());",a);
 assert.ok(a>=0&&b>a);
 assert.equal(hash(s.subarray(0,a)),'ffa508b26ab1b2a75dd19af13bfc0a70b7b68163779ed2b624d2b0f46d79d518');
 assert.equal(hash(s.subarray(b)),'832c2a3de1a05174e81c1f1e5e0b795491d9257ca631ec32938d14ca53e9453b');
});
test('reference-only Foundation ownership mapping and original 101-milestone register remain intact',()=>{
 const baseline=json('docs/int-r03-a-integration-baseline.json');
 const register=json('docs/int-r01-master-integration-readiness.json');
 assert.equal(register.milestones.length,101);
 assert.equal(new Set(register.milestones.map(x=>x.id)).size,101);
 assert.equal(register.milestones.find(x=>x.id==='021').requirement,'Application Tracking');
 assert.equal(baseline.authoritativeMdmVerified,false);
 const tables=json('database/reference/foundation-current-tables.json');
 const policies=json('database/reference/foundation-current-policies.json');
 assert.match(tables.status,/reference-only/);
 for(const [name,columns] of Object.entries({applications:['id','job_id','company_id','applicant_id','status','applied_at'],jobs:['company_id'],companies:['owner_id'],application_status_history:['application_id','changed_by','new_status'],application_documents:['application_id','owner_id','storage_path'],notification_preferences:['user_id','updated_at']})){
  const table=tables.tables.find(x=>x.table_name===name);assert.equal(table.rls,true);
  for(const column of columns)assert.ok(table.columns.some(x=>x.name===column),name+'.'+column);
 }
 for(const name of ['applications_read_participants_admin','status_history_participant_read','app_docs_participant_read']){
  const policy=policies.policies.find(x=>x.policyname===name);
  assert.equal(policy.cmd,'SELECT');assert.equal(policy.roles,'{authenticated}');assert.match(policy.qual,/auth.uid/);assert.match(policy.qual,/owner_id/);
 }
 const prefs=policies.policies.find(x=>x.policyname==='notification_preferences_own_all');
 assert.match(prefs.qual,/user_id.*auth.uid/);assert.match(prefs.with_check,/user_id.*auth.uid/);
});
