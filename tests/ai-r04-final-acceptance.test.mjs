import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readHistoricalSource} from './integration-historical-source.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const accepted='5ed89be9173f778e07c6ae0233fa7a64cc590fea';
const manifest=JSON.parse(readFileSync(new URL('docs/ai-r04-final-acceptance.json',root),'utf8'));
const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8'});
const scope=/^(client\/proposals\/ai-|server\/proposals\/(ai-|verified-admin-transaction|supabase-credential-verifier)|tests\/(ai-|admin-advisor\.test)|database\/review\/ai-|docs\/ai-r04-)/;
const explicit=["index.html","server/admin-advisor.mjs","server/founder-telegram.mjs","server/proposals/telegram-ai-orchestrator.mjs","server/proposals/telegram-founder-bot.mjs","database/proposals/account-access-gate.sql","database/reference/foundation-current-functions-private.json",".github/workflows/ai-r01-core-regression.yml","docs/ai-r03-final-acceptance.json","docs/ai-r03-final-acceptance.md"];
test('AI-R04 final retains 53 exact accepted source, fixture and evidence blobs',()=>{
 const prior=Object.fromEntries(git(['ls-tree','-r','-z',accepted]).split('\0').filter(Boolean).map(line=>{
  const [metadata,path]=line.split('\t');const [,type,sha]=metadata.split(' ');return {type,path,sha};
 }).filter(x=>x.type==='blob'&&(scope.test(x.path)||explicit.includes(x.path))).map(x=>[x.path,x.sha]));
 assert.equal(Object.keys(prior).length,53);
 assert.deepEqual(manifest.sourceBlobs,prior);
 for(const [path,expected] of Object.entries(prior)){
  let bytes=readHistoricalSource(path,root);
  const extension=JSON.parse(readFileSync(new URL('docs/ai-r05-b-index-extension.json',root),'utf8'));
  const multilingual=JSON.parse(readFileSync(new URL('docs/ai-r05-d-auth-extension.json',root),'utf8'));
  const blocks=path==='tests/ai-local-auth-acceptance.mjs'?multilingual.extensions:path==='tests/ai-r03-final-acceptance.test.mjs'?[multilingual.historicalTest]:[];
  for(const {anchor,addition} of blocks){
   const source=bytes.toString('utf8');
   assert.equal(source.split(anchor+addition).length,2,'Missing or repeated approved multilingual Auth extension');
   bytes=Buffer.from(source.replace(anchor+addition,anchor),'utf8');
  }
  const patch=path==='index.html'?extension.index:path==='tests/ai-r03-final-acceptance.test.mjs'?extension.historicalTest:null;
  if(patch){
   const source=bytes.toString('utf8');
   assert.equal(source.split(patch.anchor+patch.addition).length,2,'Missing or repeated approved multilingual extension');
   bytes=Buffer.from(source.replace(patch.anchor+patch.addition,patch.anchor),'utf8');
  }
  const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(actual,expected,'Accepted source changed: '+path);
 }
});
test('AI-R04 final preserves all four mandatory CI jobs and prior browser steps',()=>{
 const path='.github/workflows/ai-r04-employer-regression.yml';
 const predecessor=git(['show',accepted+':'+path]);
 const current=readFileSync(new URL(path,root),'utf8');
 const anchor="node --test tests/ai-employer-preparation.test.mjs tests/ai-employer-workspace.test.mjs";
 assert.equal(predecessor.split(anchor).length,2);
 assert.equal(current,predecessor.replace(anchor,anchor+' tests/ai-r04-final-acceptance.test.mjs'));
 const inherited='.github/workflows/ai-r01-core-regression.yml';
 assert.equal(readFileSync(new URL(inherited,root),'utf8'),git(['show',accepted+':'+inherited]));
});
test('AI-R04 final evidence is scoped and all permanent release gates remain closed',()=>{
 assert.equal(manifest.schemaVersion,1);
 assert.equal(manifest.acceptedRevision,accepted);
 assert.deepEqual(manifest.acceptedWorkflows,[49491476965,49491476945]);
 assert.deepEqual(manifest.acceptedJobs,{"core":152358960666,"durable-postgres":152358961016,"ai-local-auth":152358961091,"employer-core":152358960186});
 assert.deepEqual(manifest.acceptedEvidence,{"unitTests":71,"historicalIntegrityChecks":34,"candidateChromiumCases":27,"employerChromiumCases":27,"viewportWidths":[1440,390,320],"actualEmployerCandidateComponentTransitions":7,"nativeCandidateJourney":true,"nativeEmployerJourney":true,"authoritativeRoleIsolation":true,"freshConsent":true,"privateFieldIsolation":true,"administratorQuotaUnchanged":true,"physicalRecovery":true,"exactSyntheticCleanup":true,"disposableStackDestruction":true});
 assert.deepEqual(manifest.release,{"productionReady":false,"authoritativeMdmVerified":false,"productionDeploymentAuthorized":false,"productionMigrationAuthorized":false,"externalBillingAuthorized":false,"founderBotRuntimeChangesAuthorized":false,"mainMergeAuthorized":false,"automaticPublicationAuthorized":false,"applicantAssessmentAuthorized":false,"liveNotificationsAuthorized":false});
});
