// Synthetic-only continuation of the native capture. No provider writes.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstat,readFile,readdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {writeRecoveryBundle,readRecoveryBundle,verifyRestoredContent} from './v1-069-recovery-bundle.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const names=['approved','rejected'];
const files=['approved.bin','manifest.json','object.bin','rejected.bin'];
function verifyObjects(graph,objects){
  assert.equal(graph.scope,'disposable-synthetic-only');
  assert.equal(graph.company.name,'Synthetic release employer');
  assert.equal(graph.job.title,'Synthetic release vacancy');
  assert.deepEqual(Object.keys(objects).sort(),names);
  assert.equal(graph.dependencies.verifications.length,2);
  assert.equal(graph.verificationObjects.length,2);
  for(const name of names){
    const records=graph.dependencies.verifications.filter(v=>v.status===name);
    assert.equal(records.length,1);const v=records[0];
    const refs=graph.verificationObjects.filter(o=>o.verification_id===v.id);
    assert.equal(refs.length,1);const ref=refs[0],b=objects[name];
    assert.equal(ref.bucket,'employer-verification');assert.equal(ref.path,v.document_path);
    assert.ok(Buffer.isBuffer(b)&&b.length>5&&b.length<=10485760);
    assert.equal(b.subarray(0,5).toString(),'%PDF-');assert.equal(ref.size,b.length);assert.equal(ref.sha256,sha(b));
  }
}
export async function writeSealedRecovery(directory,graph,cv,objects){
  verifyObjects(graph,objects);
  const seal=await writeRecoveryBundle(directory,graph,cv);
  for(const name of names)await writeFile(join(directory,name+'.bin'),objects[name],{mode:0o600,flag:'wx'});
  // The graph manifest commits the digest and length of every verification file.
  await readSealedRecovery(directory,seal.manifestSha256);
  return seal.manifestSha256;
}
export async function readSealedRecovery(directory,seal){
  const backup=await readRecoveryBundle(directory,seal);
  assert.deepEqual((await readdir(directory)).sort(),files,'Unexpected archive inventory');
  const objects={};
  for(const name of names){
    const path=join(directory,name+'.bin'),stat=await lstat(path);
    assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal(stat.mode&0o077,0);
    assert.ok(stat.size<=10485760);objects[name]=await readFile(path);
  }
  verifyObjects(backup.graph,objects);
  return {...backup,objects};
}
export async function restoreSealedRecovery(source,target,seal){
  assert.notEqual(resolve(source),resolve(target),'Separate target required');
  const backup=await readSealedRecovery(source,seal);
  // Exclusive target creation: never overwrite or delete an existing target.
  const targetSeal=await writeSealedRecovery(target,backup.graph,backup.bytes,backup.objects);
  assert.equal(targetSeal,seal,'Restored archive seal differs');
  const restored=await readSealedRecovery(target,seal);
  verifyRestoredContent(backup,restored.graph,restored.bytes);
  for(const name of names)assert.deepEqual(restored.objects[name],backup.objects[name]);
  return {localArchiveRoundTripVerified:true,privateFilesRestored:3,providerRestorationExecuted:false};
}
