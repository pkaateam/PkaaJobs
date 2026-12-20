import test from 'node:test';
import assert from 'node:assert/strict';
import {product,operations,prepareSupportIntent} from './smart-support-v1.mjs';
const base={requestId:'syn_case001',operation:'account',impact:'question',description:'Synthetic issue with account screen',locale:'en'};
test('producer uses canonical product name and no identity or dispatch fields',()=>{
 const event=prepareSupportIntent(base);
 assert.equal(product,'PkaaJobs');
 assert.deepEqual(event,{schema:1,type:'support.requested',product,...base});
 assert.equal(Object.isFrozen(event),true);
});
test('all product operations, impacts and three supported locales produce versioned intents',()=>{
 for(const operation of operations)for(const impact of ['question','degraded','blocked','security'])for(const locale of ['en','km','zh-Hans']){
  const event=prepareSupportIntent({...base,operation,impact,locale});
  assert.equal(event.operation,operation);assert.equal(event.impact,impact);assert.equal(event.locale,locale);
 }
});
test('reject identity fields, cross-product scope, bad IDs, unsupported locale and credentials',()=>{
 for(const input of [{...base,tenant:'spoof'},{...base,product:'PkaaSmart'},{...base,operation:'invalid'},{...base,requestId:'short'},{...base,locale:'fr'},{...base,impact:'unknown'},{...base,description:'password: synthetic-secret'},{...base,description:'short'}])assert.throws(()=>prepareSupportIntent(input));
});
