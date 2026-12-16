import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readHistoricalSource} from './integration-historical-source.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const accepted='a0fa607ae7bf83fe81623f603e4b44bfa50766fe';
const manifest=JSON.parse(readFileSync(new URL('docs/ai-r06-final-acceptance.json',root),'utf8'));
const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
const scope=/^(client\/proposals\/ai-|server\/proposals\/(ai-|verified-admin-transaction|supabase-credential-verifier)|tests\/(ai-|admin-advisor\.test)|database\/review\/ai-|docs\/ai-r0[3456]-|\.github\/workflows\/ai-r0)/;
const explicit=["index.html","server/admin-advisor.mjs","server/founder-telegram.mjs","server/proposals/telegram-ai-orchestrator.mjs","server/proposals/telegram-founder-bot.mjs","database/proposals/account-access-gate.sql","database/reference/foundation-current-functions-private.json"];
const approved=Object.freeze({
 '.github/workflows/ai-r06-integrated-regression.yml':Object.freeze({before:"node --test tests/ai-r06-integrated-platform.test.mjs tests/ai-cross-module-auth-runner.test.mjs",after:"node --test tests/ai-r06-integrated-platform.test.mjs tests/ai-cross-module-auth-runner.test.mjs tests/ai-r06-final-acceptance.test.mjs"}),
 'tests/ai-cross-module-auth-runner.test.mjs':Object.freeze({before:" assert.equal(read('.github/workflows/ai-r06-integrated-regression.yml'),expected);",after:" const finalInvocation=\"node --test tests/ai-r06-integrated-platform.test.mjs tests/ai-cross-module-auth-runner.test.mjs\";\n assert.equal(expected.split(finalInvocation).length,2);\n assert.equal(read('.github/workflows/ai-r06-integrated-regression.yml'),expected.replace(finalInvocation,finalInvocation+\" tests/ai-r06-final-acceptance.test.mjs\"));"})
});
function restorePredecessor(path,source){
 const edit=approved[path];
 if(!edit)return source;
 assert.equal(source.split(edit.after).length,2,'Missing or repeated final-only extension: '+path);
 return source.replace(edit.after,()=>edit.before);
}
test('AI-R06 final retains 88 exact accepted source, fixture and evidence blobs',()=>{
 const prior=Object.fromEntries(git(['ls-tree','-r','-z',accepted]).split('\0').filter(Boolean).map(line=>{
  const [metadata,path]=line.split('\t');const [,type,sha]=metadata.split(' ');return {type,path,sha};
 }).filter(x=>x.type==='blob'&&(scope.test(x.path)||explicit.includes(x.path))).map(x=>[x.path,x.sha]));
 assert.equal(Object.keys(prior).length,88);assert.deepEqual(manifest.sourceBlobs,prior);
 for(const [path,expected] of Object.entries(prior)){
  let bytes=readHistoricalSource(path,root);
  if(Object.hasOwn(approved,path))bytes=Buffer.from(restorePredecessor(path,bytes.toString('utf8')),'utf8');
  assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),expected,'Accepted source changed: '+path);
 }
});
test('AI-R06 final preserves all six mandatory jobs, both disposable stacks and exact prior test assertions',()=>{
 for(const [path,edit] of Object.entries(approved)){
  const before=git(['show',accepted+':'+path]),current=readFileSync(new URL(path,root),'utf8');
  assert.equal(before.split(edit.before).length,2);
  assert.equal(current,before.replace(edit.before,()=>edit.after));
  assert.equal(restorePredecessor(path,current),before);
  assert.throws(()=>restorePredecessor(path,before));
  assert.throws(()=>restorePredecessor(path,current+'\n'+edit.after));
 }
 for(const inherited of ['.github/workflows/ai-r01-core-regression.yml','.github/workflows/ai-r04-employer-regression.yml','.github/workflows/ai-r05-multilingual-regression.yml','tests/ai-local-auth-acceptance.mjs','tests/ai-cross-module-auth-runner.mjs','tests/ai-cross-module-native-browser.mjs']){
  assert.equal(readFileSync(new URL(inherited,root),'utf8'),git(['show',accepted+':'+inherited]));
 }
});
test('AI-R06 final evidence remains scoped with all permanent production restrictions intact',()=>{
 assert.equal(manifest.schemaVersion,1);
 assert.equal(manifest.acceptedRevision,accepted);
 assert.deepEqual(manifest.acceptedWorkflows,[49503528800,49503528898,49503528841,49503528821]);
 assert.deepEqual(manifest.acceptedJobs,{"core":152399741058,"durable-postgres":152399740357,"ai-local-auth":152399741129,"employer-core":152399741032,"multilingual-core":152399740766,"integrated-ai-core":152399740189});
 assert.deepEqual(manifest.acceptedEvidence,{"unitTests":103,"crossModuleCompositions":65,"acceptedMultilingualHashes":76,"acceptedEmployerHashes":53,"historicalIntegrityChecks":34,"candidateChromiumCases":27,"employerChromiumCases":27,"multilingualChromiumCases":54,"nativeCandidateJourney":true,"nativeEmployerJourney":true,"nativeMultilingualJourney":true,"nativeCrossModuleJourney":true,"independentConsent":true,"roleSeparation":true,"privateFieldIsolation":true,"actualSessionRefresh":true,"administratorQuotaUnchanged":true,"physicalRecovery":true,"exactSyntheticCleanup":true,"disposableStackDestructions":2});
 assert.deepEqual(manifest.release,{"productionReady":false,"authoritativeMdmVerified":false,"productionDeploymentAuthorized":false,"productionMigrationAuthorized":false,"externalBillingAuthorized":false,"founderBotRuntimeChangesAuthorized":false,"mainMergeAuthorized":false,"automaticPublicationAuthorized":false,"applicantAssessmentAuthorized":false,"liveNotificationsAuthorized":false,"automaticMessagingAuthorized":false,"independentModelQualityVerified":false,"independentTranslationQualityVerified":false,"traditionalChineseSupported":false});
});
