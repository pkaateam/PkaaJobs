// Read-only assertion against the measured standalone CI server version.
import assert from 'node:assert/strict';
import {requireIntegratedPostgresVersion} from './admin-advisory-environment-preflight.mjs';
const [observed,...extra]=process.argv.slice(2);
assert.equal(extra.length,0);
assert.equal(observed,'160016','Expected measured standalone PostgreSQL 16.16 version');
assert.throws(()=>requireIntegratedPostgresVersion(observed),{message:'Unexpected disposable PostgreSQL server version number'});
console.log('PASS standalone PostgreSQL server version rejected by integrated PostgreSQL version guard: '+observed);
