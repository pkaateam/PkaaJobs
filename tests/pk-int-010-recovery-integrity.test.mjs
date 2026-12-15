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

import {verifyDependencyRows} from './v1-069-recovery-dependencies.mjs';
test('original dependency validator preserves synthetic review and history records',()=>{
 const ids={company:id(1),employer:id(2),job:id(3),application:id(4),candidate:id(5),other:id(7),admin:id(8)};
 const verificationIds={approved:id(10),rejected:id(11)};
 const g=structuredClone(graph);
 g.company.verification_status='verified';g.job.status='approved';
 const t='2026-01-01T00:00:00Z';
 const verifications=Object.entries(verificationIds).map(([status,v])=>({id:v,status,company_id:ids.company,employer_id:ids.employer,reviewed_by:ids.admin,document_path:ids.employer+'/'+ids.company+'/'+v+'.pdf',reviewed_at:t}));
 const reviews=['approved','rejected'].map((action,i)=>({id:id(20+i),action,job_id:ids.job,reviewer_id:ids.admin,created_at:t}));
 const history=[{id:id(30),application_id:ids.application,changed_by:ids.candidate,old_status:null,new_status:'submitted'}];
 const audit=[...verifications.map(v=>({source:'company_review',event_id:v.id,action:v.status,event_at:t,captured_at:t})),...reviews.map(v=>({source:'vacancy',event_id:v.id,action:v.action,event_at:t,captured_at:t}))];
 const result=verifyDependencyRows(g,ids,verificationIds,{verifications,reviews,history,audit,verificationBucket:{id:'employer-verification',public:false,file_size_limit:10485760,allowed_mime_types:['application/pdf','image/jpeg','image/png']}});
 assert.deepEqual(result.verifications,verifications);
 assert.deepEqual(result.reviews,reviews);
 assert.deepEqual(result.history,history);
 assert.equal(result.audit.length,4);
});

import {writeFile as writeFixtureFile} from 'node:fs/promises';
test('recovery rejects a mismatched manifest checksum',async()=>{
 const root=await mkdtemp(join(tmpdir(),'pk-int-010-manifest-'));
 const dir=join(root,'bundle');
 await writeRecoveryBundle(dir,graph,bytes);
 await assert.rejects(readRecoveryBundle(dir,'0'.repeat(64)),/Manifest integrity mismatch/);
});
test('recovery rejects accidental synthetic document corruption',async()=>{
 const root=await mkdtemp(join(tmpdir(),'pk-int-010-corrupt-'));
 const dir=join(root,'bundle');
 const seal=await writeRecoveryBundle(dir,graph,bytes);
 const damaged=Buffer.from(bytes);
 damaged[damaged.length-2]^=1;
 await writeFixtureFile(join(dir,'object.bin'),damaged);
 await assert.rejects(readRecoveryBundle(dir,seal.manifestSha256),/File integrity mismatch/);
});

test('existing recovery destination remains unchanged',async()=>{
 const root=await mkdtemp(join(tmpdir(),'pk-int-010-existing-'));
 const target=join(root,'target');
 const seal=await writeRecoveryBundle(target,graph,bytes);
 const before=await readRecoveryBundle(target,seal.manifestSha256);
 await assert.rejects(writeRecoveryBundle(target,graph,Buffer.from('%PDF-1.4\nDifferent synthetic document\n')), {code:'EEXIST'});
 assert.deepEqual(await readRecoveryBundle(target,seal.manifestSha256),before);
});
