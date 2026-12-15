// Integration for the existing disposable recruitment runner only.
// Read-only capture: no provider mutations, no production credentials persisted.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeRecoveryBundle,readRecoveryBundle,verifyRestoredContent} from './v1-069-recovery-bundle.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bucketName='application-documents';
export async function captureNativeRecovery({origin,ci,branch,marker,ids,readGraph,readFile,readAnonymous,readUnrelated}){
  assert.equal(origin,'http://127.0.0.1:54321');
  assert.equal(ci,'true');
  assert.equal(branch,'refs/heads/develop/build-006-authentication');
  assert.match(marker,uuid);
  for(const k of ['company','job','application','employer','candidate','other','admin'])assert.match(ids[k],uuid);
  assert.equal(new Set(Object.values(ids)).size,7,'Expected seven distinct synthetic identities and records');
  const check=graph=>{
    assert.equal(graph.company.id,ids.company);assert.equal(graph.company.owner_id,ids.employer);
    assert.equal(graph.job.id,ids.job);assert.equal(graph.application.id,ids.application);
    assert.equal(graph.application.applicant_id,ids.candidate);assert.equal(graph.document.owner_id,ids.candidate);
    assert.ok(graph.company.name.startsWith('Synthetic release employer'));
    assert.ok(graph.job.title.startsWith('Synthetic release vacancy'));
    assert.equal(graph.application.status,'submitted');
    assert.equal(graph.bucket.id,bucketName);
  };
  const root=await mkdtemp(join(tmpdir(),'pkaa-native-recovery-'));
  try {
    const graph=await readGraph();check(graph);
    const bytes=await readFile('candidate');
    const dir=join(root,'bundle');
    const seal=await writeRecoveryBundle(dir,graph,bytes);
    const saved=await readRecoveryBundle(dir,seal.manifestSha256);
    // Independent repeated observations are a capture consistency check, NOT a restore.
    const observed=await readGraph();check(observed);
    for(const role of ['candidate','employer','admin']){
      const current=await readFile(role);
      verifyRestoredContent(saved,observed,current);
    }
    for(const probe of [readAnonymous,readUnrelated]){
      const status=await probe();assert.ok([400,401,403,404].includes(status),'Unexpected access result');
    }
    return {captureVerified:true,baselinePermissionProbesPassed:true,restorationExecuted:false,restoredProviderPermissionsVerified:false};
  } finally {await rm(root,{recursive:true,force:true});}
}
