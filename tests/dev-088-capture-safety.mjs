import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const forbiddenKeywords=['INSERT','UPDATE','DELETE','MERGE','INTO','ALTER','CREATE','DROP','TRUNCATE','GRANT','REVOKE','VACUUM','ANALYZE','REFRESH','CALL','DO','COPY','SET','RESET','NOTIFY','LISTEN'];

function assertReadOnlyCapture(sql,path){
  const executable=sql.replace(/--[^\n]*/g,'');
  assert.equal((executable.match(/\bBEGIN\s+READ\s+ONLY\s*;/gi)||[]).length,1,path+' must open exactly one read-only transaction');
  assert.equal((executable.match(/\bCOMMIT\s*;/gi)||[]).length,1,path+' must close its transaction');
  assert.ok(executable.trim().startsWith('BEGIN READ ONLY;'),path+' must start with BEGIN READ ONLY');
  assert.ok(/COMMIT;\s*$/.test(executable.trim()),path+' must end with COMMIT');
  const statements=executable.split(';').map(statement=>statement.trim()).filter(Boolean);
  assert.ok(statements.length>=3,path+' must contain the transaction and read queries');
  for(const statement of statements){
    assert.match(statement,/^(?:BEGIN\s+READ\s+ONLY|SELECT|WITH|COMMIT)\b/i,path+' contains a non-read-only statement: '+statement.slice(0,80));
  }
  for(const keyword of forbiddenKeywords){
    assert.equal(new RegExp('\\b'+keyword+'\\b','i').test(executable),false,path+' must not contain '+keyword+' tokens');
  }
  assert.equal(/\b(pg_authid|pg_shadow)\b/i.test(executable),false,path+' must not query password catalogs');
}

const files=[
  'docs/DEV-088-foundation-readonly-capture.sql',
  'docs/DEV-088-foundation-storage-readonly-capture.sql'
];

for(const path of files){
  const sql=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  assertReadOnlyCapture(sql,path);
  console.log('PASS read-only capture safety: '+path);
}

// Exercise the guard itself: read-only CTEs are allowed; data-changing CTEs
// and SELECT INTO must fail closed before any operator runs a capture script.
const safeCte='BEGIN READ ONLY;\nWITH routines AS (SELECT 1 AS id) SELECT id FROM routines;\nCOMMIT;';
assert.doesNotThrow(()=>assertReadOnlyCapture(safeCte,'safe CTE fixture'));
for(const [name,sql] of [
  ['DELETE CTE','BEGIN READ ONLY; WITH changed AS (DELETE FROM jobs RETURNING id) SELECT * FROM changed; COMMIT;'],
  ['UPDATE CTE','BEGIN READ ONLY; WITH changed AS (UPDATE jobs SET status = \'x\' RETURNING id) SELECT * FROM changed; COMMIT;'],
  ['SELECT INTO','BEGIN READ ONLY; SELECT * INTO copied_jobs FROM jobs; COMMIT;'],
  ['DDL','BEGIN READ ONLY; CREATE TABLE unsafe_copy(id integer); COMMIT;']
]){
  assert.throws(()=>assertReadOnlyCapture(sql,name),undefined,name+' must be rejected');
}
console.log('PASS read-only guard rejects data-changing CTEs, SELECT INTO and DDL');

const core=readFileSync(new URL('../docs/DEV-088-foundation-readonly-capture.sql',import.meta.url),'utf8');
for(const table of ['jobs','companies','user_roles']){
  assert.ok(core.includes("'"+table+"'"),'Core capture must include '+table);
}
const storage=readFileSync(new URL('../docs/DEV-088-foundation-storage-readonly-capture.sql',import.meta.url),'utf8');
assert.ok(storage.includes("to_regclass('storage.buckets')"));
assert.ok(storage.includes("to_regclass('storage.objects')"));
assert.ok(storage.includes('Run only after the core schema capture'));
console.log('PASS capture scope and optional-storage preflight documentation');


const runbook=readFileSync(new URL('../docs/DEV-088-foundation-capture-runbook.md',import.meta.url),'utf8');
for(const required of [
  'read-only database role',
  'BEGIN READ ONLY;',
  'to_regclass(\'storage.buckets\')',
  'to_regclass(\'storage.objects\')',
  'either relation is absent',
  'Do not commit raw exports',
  'Capture manifest template',
  'does not prove PostgREST behavior'
]){
  assert.ok(runbook.toLowerCase().includes(required.toLowerCase()),'Operator runbook must include: '+required);
}
assert.ok(runbook.includes('No credentials') || runbook.includes('credentials'),'Operator runbook must explicitly govern credentials');
console.log('PASS authorized capture runbook controls and handoff checklist');

assert.ok(runbook.includes('node tests/dev-088-capture-manifest.mjs'),'Runbook must document the manifest validator command');
assert.ok(runbook.includes('does not inspect export file contents'),'Runbook must state manifest validator limitations');
console.log('PASS manifest validator handoff and evidence limitations are documented');
