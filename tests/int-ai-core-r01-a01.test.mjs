import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {runInNewContext} from 'node:vm';
import {mountCandidatePreparation} from '../client/proposals/ai-candidate-workspace.mjs';

const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024});
const historical='403983ab0e7defa67589ebfd1825f884ab4cae26';
const reconciled='a71613b312c7df37672af0319aae3be9d74bbd36';
const nativeConsentBaseline='313428f18819221032c16c6a48a42a942cf4d226';
const anchor="   window.addEventListener('pkaa-business-reset',localPreparation.reset);";
const listener="   window.addEventListener('pkaa-business-auth-change',localPreparation.reset);";

test('integrated host preserves the exact consent baseline and the reviewed PkaaSmart revision',()=>{
 const prior=git('show',reconciled+':index.html');
 assert.equal(prior.split(anchor).length,2);
 assert.ok(!prior.includes(listener));
 assert.equal(git('show',nativeConsentBaseline+':index.html'),prior.replace(anchor,()=>anchor+'\n'+listener));
 assert.equal(git('hash-object','index.html').trim(),'18e96b546e1938cfe010fada84bd0df084db862f');
 assert.match(read('index.html'),/const candidateCloudAlertsReleased=false;/);
 git('merge-base','--is-ancestor',historical,'HEAD');
 git('merge-base','--is-ancestor',reconciled,'HEAD');
});

test('historical accepted files match their pinned revisions and reviewed changes',()=>{
 const manifestPath='docs/ai-r06-final-acceptance.json';
 const pinned=git('show',historical+':'+manifestPath);
 assert.equal(read(manifestPath),pinned);
 const manifest=JSON.parse(pinned);
 assert.equal(Object.keys(manifest.sourceBlobs).length,88);
 const reviewedDelta={
  'client/proposals/ai-candidate-workspace.mjs':['b92cf6b9d258d2b2467281261a407760cff43b1d','9b1e4ed48f0a587e8c34647f3283d3c9c3d4b573'],
  'client/proposals/ai-employer-workspace.mjs':['07ff33f046901410d88a92a38f9fd3e7cfc94906','9f346fb0d53274e81a2927c0fb8fc852edadfbc6'],
  'tests/ai-multilingual-workspace.test.mjs':['d1cc0260db15c7cdd3b37636f905b4330f2c9e00','5b778b506e29eb71847705f3c0f4f4b8d4adab10']
 };
 for(const [path,[before,after]] of Object.entries(reviewedDelta)){
  assert.equal(manifest.sourceBlobs[path],before,path);
  assert.equal(git('rev-parse',historical+':'+path).trim(),before,path);
  assert.equal(git('hash-object',path).trim(),after,path);
 }
 for(const path of Object.keys(manifest.sourceBlobs)){
  if(path==='index.html'||Object.hasOwn(reviewedDelta,path))continue;
  assert.equal(read(path),git('show',historical+':'+path),path);
 }
 assert.equal(read('tests/ai-r06-final-acceptance.test.mjs'),git('show',historical+':tests/ai-r06-final-acceptance.test.mjs'));
});

test('native Auth-change binding withdraws candidate local consent and clears results in each supported UI locale',()=>{
 const source=read('index.html');
 const bindings=source.split('\n').filter(line=>line===listener);
 assert.equal(bindings.length,1);
 for(const locale of ['en','km','zh-Hans']){
  const fields=Object.fromEntries(['Goal','Consent','Run','Clear','Result'].map(name=>[name,Object.assign(new EventTarget(),{value:'',checked:false,disabled:false,textContent:''})]));
  const root={querySelector:id=>fields[id.replace('#smartLocalPreparation','')]};
  const localPreparation=mountCandidatePreparation({root,getLocale:()=>locale,isActive:()=>true});
  assert.ok(localPreparation);
  const window=new EventTarget();
  runInNewContext(bindings[0],{window,localPreparation});
  fields.Goal.value='evidence';
  fields.Goal.dispatchEvent(new Event('change'));
  fields.Consent.checked=true;
  fields.Consent.dispatchEvent(new Event('change'));
  assert.equal(fields.Run.disabled,false);
  fields.Run.dispatchEvent(new Event('click'));
  assert.ok(fields.Result.textContent);
  window.dispatchEvent(new Event('pkaa-business-auth-change'));
  assert.equal(fields.Goal.value,'');
  assert.equal(fields.Consent.checked,false);
  assert.equal(fields.Result.textContent,'');
  assert.equal(fields.Run.disabled,true);
  fields.Run.dispatchEvent(new Event('click'));
  assert.equal(fields.Result.textContent,'');
 }
});
