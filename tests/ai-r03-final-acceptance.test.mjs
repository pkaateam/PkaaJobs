import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readHistoricalSource} from './integration-historical-source.mjs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
const root=new URL('../',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('docs/ai-r03-final-acceptance.json',root),'utf8'));
test('AI-R03 final source integrity retains 34 accepted source and fixture blobs',()=>{
 assert.equal(Object.keys(manifest.sourceBlobs).length,34);
 for(const [path,expected] of Object.entries(manifest.sourceBlobs)){
  assert.match(path,/^(?:index\.html|(?:client|server|database|tests)\/[a-zA-Z0-9_./-]+)$/);
  assert.ok(!path.split('/').includes('..'));
  let bytes=readHistoricalSource(path,root);
  // Preserve historical blob hash; only the exact reviewed additive hook may differ.
  if(path==='index.html'){
   const patch=JSON.parse(readFileSync(new URL('docs/ai-r05-b-index-extension.json',root),'utf8')).index;
   const source=bytes.toString('utf8');
   assert.equal(source.split(patch.anchor+patch.addition).length,2,'Missing or repeated multilingual extension');
   bytes=Buffer.from(source.replace(patch.anchor+patch.addition,patch.anchor),'utf8');
  }
  if(path==='index.html'){
   const patch=JSON.parse(readFileSync(new URL('docs/ai-r04-b-index-extension.json',root),'utf8'));
   const source=bytes.toString('utf8'),addition=patch.addition+patch.anchor;
   assert.equal(source.split(addition).length,2,'Missing or repeated approved employer extension');
   bytes=Buffer.from(source.replace(addition,patch.anchor),'utf8');
  }
  if(path==='tests/ai-local-auth-acceptance.mjs'){
   let source=bytes.toString('utf8');
   // Reverse newest independently reviewed additive fixture blocks first.
   const multilingual=JSON.parse(readFileSync(new URL('docs/ai-r05-d-auth-extension.json',root),'utf8'));
   assert.equal(multilingual.extensions.length,2);
   for(const {anchor,addition} of multilingual.extensions){
    assert.equal(source.split(anchor+addition).length,2,'Missing or repeated multilingual Auth extension');
    source=source.replace(anchor+addition,anchor);
   }
   for(const file of ['docs/ai-r04-e-auth-extension.json','docs/ai-r04-d-auth-extension.json']){
    const extension=JSON.parse(readFileSync(new URL(file,root),'utf8'));
    assert.equal(extension.extensions.length,2);
    for(const {anchor,addition} of extension.extensions){
     assert.equal(source.split(anchor+addition).length,2,'Missing or repeated employer Auth extension');
     source=source.replace(anchor+addition,anchor);
    }
   }
   bytes=Buffer.from(source,'utf8');
  }
  const actual=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
  assert.equal(actual,expected,'Accepted source changed: '+path);
 }
});
test('AI-R03 final retains all three mandatory workflow gates and existing test execution',()=>{
 const predecessor=execFileSync('git',['show',manifest.acceptedRevision+':.github/workflows/ai-r01-core-regression.yml'],{cwd:root,encoding:'utf8'});
 const current=readFileSync(new URL('.github/workflows/ai-r01-core-regression.yml',root),'utf8');
 const anchor='tests/ai-candidate-workspace.test.mjs';
 assert.equal(predecessor.split(anchor).length,2);
 assert.equal(current,predecessor.replace(anchor,anchor+' tests/ai-r03-final-acceptance.test.mjs'));
});
test('AI-R03 final evidence is scoped and production gates remain explicitly closed',()=>{
 assert.equal(manifest.acceptedRevision,'fbf6fe727b26cf758a954fcfa5679545f5637a4f');
 assert.equal(manifest.acceptedWorkflow,49486618994);
 assert.deepEqual(manifest.acceptedJobs,{core:152342793178,'durable-postgres':152342792704,'ai-local-auth':152342793188});
 assert.equal(manifest.acceptedEvidence.unitTests,56);
 assert.equal(manifest.acceptedEvidence.chromiumGoalLanguageCases,27);
 assert.deepEqual(manifest.acceptedEvidence.viewportWidths,[1440,390,320]);
 assert.equal(manifest.acceptedEvidence.nativeFullPageJourney,true);
 assert.deepEqual(manifest.release,{productionReady:false,authoritativeMdmVerified:false,productionDeploymentAuthorized:false,productionMigrationAuthorized:false,externalBillingAuthorized:false,founderBotRuntimeChangesAuthorized:false,mainMergeAuthorized:false});
});
