import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeRecoveryBundle,readRecoveryBundle,verifyRestoredContent} from './v1-069-recovery-bundle.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const graph={scope:'disposable-synthetic-only',company:{id:id(1),owner_id:id(2)},job:{id:id(3),company_id:id(1),created_by:id(2)},application:{id:id(4),job_id:id(3),company_id:id(1),applicant_id:id(5)},document:{id:id(6),application_id:id(4),owner_id:id(5),storage_path:id(5)+'/'+id(4)+'/cv.pdf',content_type:'application/pdf'},bucket:{id:'application-documents',public:false,file_size_limit:10485760,allowed_mime_types:['application/pdf']}};
const bytes=Buffer.from('%PDF-1.4\nSynthetic fixture\n%%EOF\n');
test('original bundle round trip preserves graph and bytes',async()=>{
 const root=await mkdtemp(join(tmpdir(),'pk-int-010-'));
 const dir=join(root,'bundle');
 const seal=await writeRecoveryBundle(dir,graph,bytes);
 const backup=await readRecoveryBundle(dir,seal.manifestSha256);
 assert.deepEqual(backup.graph,graph);
 assert.deepEqual(backup.bytes,bytes);
 assert.deepEqual(verifyRestoredContent(backup,graph,bytes),{graphMatch:true,bytesMatch:true,providerPermissionsVerified:false});
});
test('separate local destination preserves manifest and content',async()=>{
 const root=await mkdtemp(join(tmpdir(),'pk-int-010-'));
 const source=join(root,'source'),target=join(root,'target');
 const seal=await writeRecoveryBundle(source,graph,bytes);
 const backup=await readRecoveryBundle(source,seal.manifestSha256);
 const restored=await writeRecoveryBundle(target,backup.graph,backup.bytes);
 assert.deepEqual(restored,seal);
 assert.deepEqual(await readRecoveryBundle(target,restored.manifestSha256),backup);
});

import {createHash} from 'node:crypto';
import {writeSealedRecovery,readSealedRecovery,restoreSealedRecovery} from './v1-069-sealed-recovery.mjs';
test('sealed three-document recovery preserves original bytes',async()=>{
 const root=await mkdtemp(join(tmpdir(),'pk-int-010-sealed-'));
 const g=structuredClone(graph);
 g.company.name='Synthetic release employer';
 g.job.title='Synthetic release vacancy';
 const objects={approved:Buffer.from('%PDF-1.4\nApproved synthetic\n'),rejected:Buffer.from('%PDF-1.4\nRejected synthetic\n')};
 g.dependencies={verifications:Object.keys(objects).map((status,i)=>({id:id(10+i),status,document_path:'synthetic/'+status+'.pdf'}))};
 g.verificationObjects=g.dependencies.verifications.map(v=>({verification_id:v.id,bucket:'employer-verification',path:v.document_path,size:objects[v.status].length,sha256:createHash('sha256').update(objects[v.status]).digest('hex')}));
 const source=join(root,'source'),target=join(root,'target');
 const seal=await writeSealedRecovery(source,g,bytes,objects);
 const result=await restoreSealedRecovery(source,target,seal);
 assert.deepEqual(result,{localArchiveRoundTripVerified:true,privateFilesRestored:3,providerRestorationExecuted:false});
 assert.deepEqual(await readSealedRecovery(target,seal),await readSealedRecovery(source,seal));
});

test('recovery preserves independent copies of synthetic document bytes',async()=>{
 const root=await mkdtemp(join(tmpdir(),'pk-int-010-copy-'));
 const source=join(root,'source'),target=join(root,'target');
 const original=Buffer.from(bytes);
 const seal=await writeRecoveryBundle(source,structuredClone(graph),original);
 const backup=await readRecoveryBundle(source,seal.manifestSha256);
 await writeRecoveryBundle(target,backup.graph,backup.bytes);
 const restored=await readRecoveryBundle(target,seal.manifestSha256);
 assert.deepEqual(restored.bytes,original);
 assert.deepEqual(restored.graph.document,graph.document);
 assert.deepEqual(restored.graph.application,graph.application);
 assert.deepEqual(restored.graph.job,graph.job);
 assert.deepEqual(restored.graph.company,graph.company);
});
