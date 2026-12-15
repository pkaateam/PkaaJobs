import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {buildCrossModuleFixture,extensions} from './ai-cross-module-auth-runner.mjs';
const root=new URL('../',import.meta.url),accepted='3288cd458cb54891327ff62a830b118be6407708';
const read=p=>readFileSync(new URL(p,root),'utf8'),prior=p=>execFileSync('git',['show',accepted+':'+p],{cwd:root,encoding:'utf8'});
test('cross-module disposable fixture extends only two exact accepted Auth anchors',()=>{
 const source=read('tests/ai-local-auth-acceptance.mjs');assert.equal(source,prior('tests/ai-local-auth-acceptance.mjs'));
 let derived=buildCrossModuleFixture(source);assert.equal(extensions.length,2);
 for(const {anchor,addition} of [...extensions].reverse()){assert.equal(derived.split(anchor+addition).length,2);derived=derived.replace(anchor+addition,anchor);}
 assert.equal(derived,source);assert.throws(()=>buildCrossModuleFixture(''));assert.throws(()=>buildCrossModuleFixture(source+extensions[0].anchor));
});
test('cross-module workflow retains exact inherited disposable stack setup and teardown',()=>{
 const inherited=prior('.github/workflows/ai-r01-core-regression.yml');
 const start=inherited.indexOf('      - uses: supabase/setup-cli@v3',inherited.indexOf('  ai-local-auth:'));
 assert.ok(start>0);
 const suffix=inherited.slice(start).replace('          PK_AI_AUTH_OPT_IN: disposable-ai-auth-only\n','          PK_AI_AUTH_OPT_IN: disposable-ai-auth-only\n          PK_AI_CROSS_MODULE_OPT_IN: disposable-cross-module-only\n').replace('node tests/ai-local-auth-acceptance.mjs "$status_file" "$container"','node tests/ai-cross-module-auth-runner.mjs "$status_file" "$container"');
 const previous=prior('.github/workflows/ai-r06-integrated-regression.yml');
 const expected=previous.replace('timeout-minutes: 5','timeout-minutes: 20').replace('node --test tests/ai-r06-integrated-platform.test.mjs','node --test tests/ai-r06-integrated-platform.test.mjs tests/ai-cross-module-auth-runner.test.mjs')+suffix;
 const finalInvocation="node --test tests/ai-r06-integrated-platform.test.mjs tests/ai-cross-module-auth-runner.test.mjs";
 assert.equal(expected.split(finalInvocation).length,2);
 assert.equal(read('.github/workflows/ai-r06-integrated-regression.yml'),expected.replace(finalInvocation,finalInvocation+" tests/ai-r06-final-acceptance.test.mjs"));
 assert.equal(read('.github/workflows/ai-r01-core-regression.yml'),inherited);
});
