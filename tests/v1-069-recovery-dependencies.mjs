// Extend the original disposable capture, not the production recovery API.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,readFile,lstat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captureNativeRecovery} from './v1-069-native-capture.mjs';
import {writeSealedRecovery,restoreSealedRecovery} from './v1-069-sealed-recovery.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const sorted=rows=>[...rows].sort((a,b)=>a.id.localeCompare(b.id));
function rows(value,count){assert.ok(Array.isArray(value));assert.equal(value.length,count);for(const r of value)assert.match(r.id,uuid);assert.equal(new Set(value.map(r=>r.id)).size,count);return sorted(value);}
export function verifyDependencyRows(graph,ids,verificationIds,d){
  assert.equal(graph.company.verification_status,'verified');assert.equal(graph.job.status,'approved');
  for(const id of Object.values(verificationIds))assert.match(id,uuid);
  assert.deepEqual(Object.keys(verificationIds).sort(),['approved','rejected']);assert.equal(new Set([...Object.values(ids),...Object.values(verificationIds)]).size,9);
  const verifications=rows(d.verifications,2),reviews=rows(d.reviews,2),history=rows(d.history,1);
  for(const v of verifications){assert.ok(['approved','rejected'].includes(v.status));assert.equal(v.id,verificationIds[v.status]);assert.equal(v.company_id,ids.company);assert.equal(v.employer_id,ids.employer);assert.equal(v.reviewed_by,ids.admin);assert.equal(v.document_path,`${ids.employer}/${ids.company}/${v.id}.pdf`);assert.ok(Number.isFinite(Date.parse(v.reviewed_at)));}
  assert.deepEqual(verifications.map(v=>v.status).sort(),['approved','rejected']);
  for(const v of reviews){assert.equal(v.job_id,ids.job);assert.equal(v.reviewer_id,ids.admin);assert.ok(Number.isFinite(Date.parse(v.created_at)));}
  assert.deepEqual(reviews.map(v=>v.action).sort(),['approved','rejected']);
  assert.equal(history[0].application_id,ids.application);assert.equal(history[0].changed_by,ids.candidate);assert.equal(history[0].old_status,null);assert.equal(history[0].new_status,'submitted');
  const expected=[...verifications.map(v=>({source:'company_review',event_id:v.id,action:v.status,event_at:v.reviewed_at})),...reviews.map(v=>({source:'vacancy',event_id:v.id,action:v.action,event_at:v.created_at}))];
  assert.equal(d.audit.length,expected.length);
  const audit=[...d.audit].sort((a,b)=>(a.source+'/'+a.event_id).localeCompare(b.source+'/'+b.event_id));
  for(const e of expected){const matches=audit.filter(a=>a.source===e.source&&a.event_id===e.event_id);assert.equal(matches.length,1);assert.equal(matches[0].action,e.action);assert.equal(matches[0].event_at,e.event_at);assert.ok(Number.isFinite(Date.parse(matches[0].captured_at)));}
  const b=d.verificationBucket;assert.equal(b.id,'employer-verification');assert.equal(b.public,false);assert.equal(b.file_size_limit,10485760);assert.deepEqual([...b.allowed_mime_types].sort(),['application/pdf','image/jpeg','image/png']);
  return {verifications,reviews,history,audit,verificationBucket:b};
}
export async function captureNativeRecoveryWithDependencies({readGraph,readDependencyRows,readVerificationFile,verificationIds,...input}){
  const root=await mkdtemp(join(tmpdir(),'pkaa-recovery-dependencies-'));
  let first=true,capturedGraph,capturedCV;
  try{
    const result=await captureNativeRecovery({...input,readFile:async role=>{const bytes=await input.readFile(role);if(role==='candidate'&&capturedCV===undefined)capturedCV=Buffer.from(bytes);return bytes;},readGraph:async()=>{
      const graph=await readGraph();
      const dependencies=verifyDependencyRows(graph,input.ids,verificationIds,await readDependencyRows());
      const verificationObjects=[];
      for(const v of dependencies.verifications){
        const owner=await readVerificationFile('employer',v.document_path),admin=await readVerificationFile('admin',v.document_path);
        assert.ok(Buffer.isBuffer(owner)&&Buffer.isBuffer(admin));assert.ok(owner.length>5&&owner.length<=10485760);assert.equal(owner.subarray(0,5).toString(),'%PDF-');assert.deepEqual(owner,admin,'Verification document participant mismatch');
        const path=join(root,v.status+'.bin');
        if(first)await writeFile(path,owner,{flag:'wx',mode:0o600});
        const stat=await lstat(path);assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal(stat.mode&0o077,0);
        const saved=await readFile(path);assert.deepEqual(saved,owner,'Verification backup content changed');
        verificationObjects.push({verification_id:v.id,bucket:'employer-verification',path:v.document_path,size:saved.length,sha256:sha(saved)});
      }
      const complete={...graph,dependencies,verificationObjects};
      if(first)capturedGraph=structuredClone(complete);
      first=false;
      return complete;
    }});
    const objects={approved:await readFile(join(root,'approved.bin')),rejected:await readFile(join(root,'rejected.bin'))};
    const source=join(root,'sealed-backup'),target=join(root,'separate-restore');
    const seal=await writeSealedRecovery(source,capturedGraph,capturedCV,objects);
    const restored=await restoreSealedRecovery(source,target,seal);
    assert.deepEqual(restored,{localArchiveRoundTripVerified:true,privateFilesRestored:3,providerRestorationExecuted:false});
    // Keep the prior runner return contract and provider acceptance gate unchanged.
    console.log('PASS V1-069 sealed synthetic archive restored to separate private filesystem target; three files; no provider restore');
    return result;
  } finally {await rm(root,{recursive:true,force:true});}
}
