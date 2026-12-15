import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const files=[
  'docs/DEV-088-foundation-readonly-capture.sql',
  'docs/DEV-088-foundation-storage-readonly-capture.sql'
];

for(const path of files){
  const sql=readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const executable=sql.replace(/--[^\n]*/g,'');
  assert.equal((executable.match(/\bBEGIN\s+READ\s+ONLY\s*;/gi)||[]).length,1,path+' must open exactly one read-only transaction');
  assert.equal((executable.match(/\bCOMMIT\s*;/gi)||[]).length,1,path+' must close its transaction');
  assert.ok(executable.trim().startsWith('BEGIN READ ONLY;'),path+' must start with BEGIN READ ONLY');
  assert.ok(/COMMIT;\s*$/.test(executable.trim()),path+' must end with COMMIT');
  for(const statement of ['INSERT','UPDATE','DELETE','MERGE','ALTER','CREATE','DROP','TRUNCATE','GRANT','REVOKE','VACUUM','ANALYZE','REFRESH','CALL']){
    const pattern=new RegExp('^\\s*'+statement+'\\b','im');
    assert.equal(pattern.test(executable),false,path+' must not contain '+statement+' statements');
  }
  assert.equal(/\b(pg_authid|pg_shadow)\b/i.test(executable),false,path+' must not query password catalogs');
  console.log('PASS read-only capture safety: '+path);
}

const core=readFileSync(new URL('../docs/DEV-088-foundation-readonly-capture.sql',import.meta.url),'utf8');
for(const table of ['jobs','companies','user_roles']){
  assert.ok(core.includes("'"+table+"'"),'Core capture must include '+table);
}
const storage=readFileSync(new URL('../docs/DEV-088-foundation-storage-readonly-capture.sql',import.meta.url),'utf8');
assert.ok(storage.includes("to_regclass('storage.buckets')"));
assert.ok(storage.includes("to_regclass('storage.objects')"));
assert.ok(storage.includes('Run only after the core schema capture'));
console.log('PASS capture scope and optional-storage preflight documentation');
