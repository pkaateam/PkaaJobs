import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const page=read('index.html');
const gate=read('database/proposals/account-access-gate.sql');
const audit=read('database/proposals/account-access-audit.sql');
const tag=id=>{const match=page.match(new RegExp('<[^>]+id="'+id+'"[^>]*>','g'));assert.equal(match?.length,1,id+' unique');return match[0];};
for(const id of ['adminAccountAccessControls','adminAccountAccessTarget','adminAccountAccessReason','adminAccountSuspend','adminAccountRestore'])assert.match(tag(id),/\bdisabled(?:\s|>)/,id+' must remain disabled until release approval');
for(const id of ['adminAccountSuspend','adminAccountRestore']){
 assert.doesNotMatch(tag(id),/\bonclick\s*=/i);
 assert.ok(!page.includes("handle('"+id+"'")&&!page.includes('handle("'+id+'"'),'No suspension mutation handler before acceptance');
}
for(const id of ['adminIntegratedSource','adminEvidenceSource','adminIntegratedAction']){
 const select=page.match(new RegExp('<select id="'+id+'">([\\s\\S]*?)</select>'))?.[1];
 assert.ok(select,id);
 for(const value of id==='adminIntegratedAction'?['suspended','restored']:['account_access']){
   assert.match(select,new RegExp('<option value="'+value+'" disabled\\b'));
 }
}
assert.match(gate,/^\s*(?:--[^\n]*\n)*begin;/i);
assert.match(gate,/rollback;\s*$/i);
assert.equal((gate.match(/^commit\s*;/gim)||[]).length,0);
assert.match(audit,/^\s*\/\*[\s\S]*\*\/\s*$/);
assert.equal((audit.match(/Existing definition changed:/g)||[]).length,5);
assert.equal((gate.match(/Existing definition changed:/g)||[]).length,11);
assert.ok(gate.includes('account_access_one_pending'));
assert.ok(gate.includes('revoke all on function private.advance_account_access_operation(uuid,text,text) from public, anon, authenticated, service_role;'));
assert.ok(audit.includes('null::text,e.occurred_at'),'Combined audit must not reveal suspension reason');
const workflow=read('.github/workflows/auth-verification.yml');
assert.ok(workflow.includes('node tests/account-access-orchestrator.mjs'));
console.log('PASS inactive account suspension release barrier and proposal inventory (static only; not backend acceptance)');

for(const id of ['adminReconciliationControls','adminReconciliationRequest','adminReconciliationLookup'])assert.match(tag(id),/\bdisabled(?:\s|>)/,id+' must remain disabled before endpoint acceptance');
assert.doesNotMatch(tag('adminReconciliationLookup'),/\bonclick\s*=/i);
assert.ok(!page.includes("handle('adminReconciliationLookup'")&&!page.includes('handle("adminReconciliationLookup"'),'No reconciliation request handler before acceptance');
for(const id of ['adminReconciliationHeading','adminReconciliationNotice','adminReconciliationLookup'])for(const lang of ['en','km','zh'])assert.match(tag(id),new RegExp('data-profile-'+lang+'="[^"]+"'),id+' localized '+lang);
assert.equal((page.match(/\$\('adminReconciliationRecords'\)\?\.replaceChildren\(\)/g)||[]).length,2,'Clear reconciliation results on role loss and account reset');
for(const file of ['account-access-rate-limit.sql','account-access-ban-provenance.sql','account-access-reconciliation.sql'])assert.match(read('database/proposals/'+file),/^\s*\/\*[\s\S]*\*\/\s*$/);
console.log('PASS reconciliation dashboard disabled controls, localization, cleanup and inactive SQL proposals');
