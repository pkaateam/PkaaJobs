import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readHistoricalSource} from './integration-historical-source.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const accepted='54937364984948f205af887284f2da5cb782b1c9';
const manifest=JSON.parse(readFileSync(new URL('docs/ai-r05-final-acceptance.json',root),'utf8'));
const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
const scope=/^(client\/proposals\/ai-|server\/proposals\/(ai-|verified-admin-transaction|supabase-credential-verifier)|tests\/(ai-|admin-advisor\.test)|database\/review\/ai-|docs\/ai-r0[345]-)/;
const explicit=["index.html","server/admin-advisor.mjs","server/founder-telegram.mjs","server/proposals/telegram-ai-orchestrator.mjs","server/proposals/telegram-founder-bot.mjs","database/proposals/account-access-gate.sql","database/reference/foundation-current-functions-private.json",".github/workflows/ai-r01-core-regression.yml",".github/workflows/ai-r04-employer-regression.yml"];
// F01: reverse only the reviewed correction to the predecessor test assertion.
const priorAssertion=" for(const path of ['index.html','client/proposals/ai-multilingual-foundation.mjs','client/proposals/ai-multilingual-workspace.mjs','tests/ai-multilingual-browser-acceptance.mjs','docs/ai-r03-final-acceptance.json','docs/ai-r04-final-acceptance.json','.github/workflows/ai-r01-core-regression.yml','.github/workflows/ai-r04-employer-regression.yml','.github/workflows/ai-r05-multilingual-regression.yml'])assert.equal(read(path),prior(path));";
const correctedAssertion=" for(const path of ['index.html','client/proposals/ai-multilingual-foundation.mjs','client/proposals/ai-multilingual-workspace.mjs','tests/ai-multilingual-browser-acceptance.mjs','docs/ai-r03-final-acceptance.json','docs/ai-r04-final-acceptance.json','.github/workflows/ai-r01-core-regression.yml','.github/workflows/ai-r04-employer-regression.yml','.github/workflows/ai-r05-multilingual-regression.yml']){\n  const before=prior(path);\n  if(path==='.github/workflows/ai-r05-multilingual-regression.yml'){\n   const anchor='node --test tests/ai-multilingual-foundation.test.mjs tests/ai-multilingual-workspace.test.mjs';\n   assert.equal(before.split(anchor).length,2);\n   assert.equal(read(path),before.replace(anchor,anchor+' tests/ai-r05-final-acceptance.test.mjs'));\n  }else assert.equal(read(path),before);\n }";
function predecessorWorkspaceTest(source){
 assert.equal(source.split(correctedAssertion).length,2,'Missing or repeated F01 workflow assertion correction');
 return source.replace(correctedAssertion,()=>priorAssertion);
}
test('AI-R05 final retains 76 exact accepted source, fixture and evidence blobs',()=>{
 const prior=Object.fromEntries(git(['ls-tree','-r','-z',accepted]).split('\0').filter(Boolean).map(line=>{
  const [metadata,path]=line.split('\t');const [,type,sha]=metadata.split(' ');return {type,path,sha};
 }).filter(x=>x.type==='blob'&&(scope.test(x.path)||explicit.includes(x.path))).map(x=>[x.path,x.sha]));
 assert.equal(Object.keys(prior).length,76);
 assert.deepEqual(manifest.sourceBlobs,prior);
 for(const [path,expected] of Object.entries(prior)){
  let bytes=readHistoricalSource(path,root);
  if(path==='tests/ai-multilingual-workspace.test.mjs')bytes=Buffer.from(predecessorWorkspaceTest(bytes.toString('utf8')),'utf8');
  const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(actual,expected,'Accepted source changed: '+path);
 }
});
test('AI-R05 final preserves all five mandatory CI jobs and existing browser execution',()=>{
 const path='.github/workflows/ai-r05-multilingual-regression.yml';
 const predecessor=git(['show',accepted+':'+path]);
 const current=readHistoricalSource(path,root,'utf8');
 const anchor="node --test tests/ai-multilingual-foundation.test.mjs tests/ai-multilingual-workspace.test.mjs";
 assert.equal(predecessor.split(anchor).length,2);
 assert.equal(current,predecessor.replace(anchor,anchor+' tests/ai-r05-final-acceptance.test.mjs'));
 for(const inherited of ['.github/workflows/ai-r01-core-regression.yml','.github/workflows/ai-r04-employer-regression.yml']){
  assert.equal(readFileSync(new URL(inherited,root),'utf8'),git(['show',accepted+':'+inherited]));
 }
});
test('AI-R05 final evidence remains scoped and permanent release gates stay closed',()=>{
 assert.equal(manifest.schemaVersion,1);
 assert.equal(manifest.acceptedRevision,accepted);
 assert.deepEqual(manifest.acceptedWorkflows,[49499016314,49499016307,49499016626]);
 assert.deepEqual(manifest.acceptedJobs,{"core":152384395266,"durable-postgres":152384395191,"ai-local-auth":152384394839,"employer-core":152384394948,"multilingual-core":152384395700});
 assert.deepEqual(manifest.acceptedEvidence,{"unitTests":90,"acceptedEmployerHashes":53,"historicalIntegrityChecks":34,"candidateChromiumCases":27,"employerChromiumCases":27,"multilingualChromiumCases":54,"fixedPhraseLanguageCases":18,"viewportWidths":[1440,390,320],"nativeCandidateJourney":true,"nativeEmployerJourney":true,"nativeMultilingualJourney":true,"guestPhrasePreparation":true,"actualCandidateEmployerRefresh":true,"consentReset":true,"originalTranslationIsolation":true,"privateFieldIsolation":true,"administratorQuotaUnchanged":true,"physicalRecovery":true,"exactSyntheticCleanup":true,"disposableStackDestruction":true});
 assert.deepEqual(manifest.release,{"productionReady":false,"authoritativeMdmVerified":false,"productionDeploymentAuthorized":false,"productionMigrationAuthorized":false,"externalBillingAuthorized":false,"founderBotRuntimeChangesAuthorized":false,"mainMergeAuthorized":false,"automaticPublicationAuthorized":false,"applicantAssessmentAuthorized":false,"liveNotificationsAuthorized":false,"automaticMessagingAuthorized":false,"independentTranslationQualityVerified":false,"traditionalChineseSupported":false});
});

test('F01 retains exact predecessor test except approved workflow continuity correction',()=>{
 const path='tests/ai-multilingual-workspace.test.mjs';
 const predecessor=git(['show',accepted+':'+path]);
 const current=readHistoricalSource(path,root,'utf8');
 assert.equal(predecessor.split(priorAssertion).length,2);
 assert.equal(current,predecessor.replace(priorAssertion,()=>correctedAssertion));
 assert.equal(predecessorWorkspaceTest(current),predecessor);
 assert.throws(()=>predecessorWorkspaceTest(predecessor));
 assert.throws(()=>predecessorWorkspaceTest(current+'\n'+correctedAssertion));
});
