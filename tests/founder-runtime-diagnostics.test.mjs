import test from 'node:test';
import assert from 'node:assert/strict';
import {founderDiagnostic} from './local-founder-runtime.mjs';
test('known stages expose only fixed label and numeric HTTP status',()=>{
 for(const [path,stage] of Object.entries({'/auth/v1/user':'identity','/rest/v1/user_roles':'roles','/rest/v1/rpc/founder_active_session':'session','/rest/v1/rpc/admin_control_overview':'overview','/rest/v1/rpc/admin_security_incident_summary':'incidents'}))assert.equal(founderDiagnostic(path,403),'Founder runtime '+stage+' HTTP 403');
});
test('unknown paths and untrusted status values never appear in logs',()=>{
 assert.equal(founderDiagnostic('/private/sensitive-value',200),'Founder runtime unknown-stage');
 assert.equal(founderDiagnostic('/auth/v1/user','sensitive-value'),'Founder runtime identity transport-failure');
 assert.equal(founderDiagnostic('/auth/v1/user',999),'Founder runtime identity transport-failure');
});
