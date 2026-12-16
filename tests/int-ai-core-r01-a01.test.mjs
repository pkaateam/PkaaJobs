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
const anchor="   window.addEventListener('pkaa-business-reset',localPreparation.reset);";
const listener="   window.addEventListener('pkaa-business-auth-change',localPreparation.reset);";

test('integrated host is exactly the reconciled host plus one consent lifecycle binding',()=>{
 const prior=git('show',reconciled+':index.html');
 assert.equal(prior.split(anchor).length,2);
 assert.ok(!prior.includes(listener));
 assert.equal(read('index.html'),prior.replace(anchor,()=>anchor+'\n'+listener));
 assert.match(read('index.html'),/const candidateCloudAlertsReleased=false;/);
 git('merge-base','--is-ancestor',historical,'HEAD');
 git('merge-base','--is-ancestor',reconciled,'HEAD');
});

test('historical accepted files and assertions remain byte-identical except the explicitly reviewed integrated host',()=>{
 const manifestPath='docs/ai-r06-final-acceptance.json';
 const pinned=git('show',historical+':'+manifestPath);
 assert.equal(read(manifestPath),pinned);
 const manifest=JSON.parse(pinned);
 assert.equal(Object.keys(manifest.sourceBlobs).length,88);
 for(const path of Object.keys(manifest.sourceBlobs)){
  if(path==='index.html')continue;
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
