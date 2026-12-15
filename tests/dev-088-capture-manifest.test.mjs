import assert from 'node:assert/strict';
import {validateCaptureManifest} from './dev-088-capture-manifest.mjs';

const valid={
  capture_id:'DEV-088-FND-20261215-01',
  environment:'staging',
  project_reference:'provider-project-ref-redacted',
  capture_date_time_utc:'2026-12-15T09:00:00Z',
  operator_role:'readonly_metadata_operator',
  core_capture_file_revision:'e5ef9f180b057d9a2b96f2528a142cdda1ffb0db',
  core_transaction_read_only:'yes',
  core_result_files:['core-01.csv','core-02.csv'],
  storage_preflight:'both_present',
  storage_capture_run:true,
  storage_result_files:['storage-01.csv'],
  redaction_reviewer:'authorized-reviewer',
  redaction_review_date:'2026-12-15',
  errors_or_omissions:[],
  raw_export_location:'restricted-vault://DEV-088-FND-20261215-01'
};
assert.deepEqual(validateCaptureManifest(valid),[],'Complete capture manifest should be accepted');
const missing={...valid,storage_preflight:'one_or_both_absent',storage_capture_run:false,storage_result_files:[]};
assert.deepEqual(validateCaptureManifest(missing),[],'Storage-absent manifest should be accepted when optional capture is skipped');
for(const [name,mutate] of [
  ['read-write transaction',m=>m.core_transaction_read_only='no'],
  ['missing core exports',m=>m.core_result_files=[]],
  ['Storage capture skipped despite both relations existing',m=>m.storage_capture_run=false],
  ['Storage results missing',m=>m.storage_result_files=[]],
  ['Storage executed despite missing relation',m=>{m.storage_preflight='one_or_both_absent';m.storage_capture_run=true;}],
  ['unresolved Storage preflight',m=>m.storage_preflight='query_failed'],
  ['incomplete export',m=>m.errors_or_omissions=['policy query failed']],
  ['public raw export URL',m=>m.raw_export_location='https://example.invalid/export'],
  ['credential-like field',m=>m.access_token='should-never-be-here'],
  ['bad revision',m=>m.core_capture_file_revision='abc'],
  ['non-UTC timestamp',m=>m.capture_date_time_utc='2026-12-15T09:00:00+07:00'],
  ['impossible capture calendar date',m=>m.capture_date_time_utc='2026-02-31T09:00:00Z'],
  ['impossible redaction calendar date',m=>m.redaction_review_date='2026-02-31']
]){
  const fixture=structuredClone(valid);mutate(fixture);
  assert.ok(validateCaptureManifest(fixture).length>0,name+' must be rejected');
}
console.log('PASS capture manifest: complete core capture, conditional Storage logic, evidence completeness and credential/public-link safeguards');
