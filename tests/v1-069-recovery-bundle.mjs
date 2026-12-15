// DEV-113: local-only recovery evidence component for the existing native recovery drill.
// No database, network, credentials, account changes, or Storage API operations.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile, readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = ['id','company_id','job_id','applicant_id','owner_id','application_id','created_by'];
function checkGraph(graph) {
  assert.equal(graph.scope, 'disposable-synthetic-only');
  const {company, job, application, document, bucket} = graph;
  for (const row of [company, job, application, document]) {
    assert.ok(row && typeof row === 'object');
    for (const k of ids) if (Object.hasOwn(row,k)) assert.match(row[k],uuid);
    assert.match(row.id,uuid);
  }
  assert.match(company.owner_id,uuid); assert.match(job.created_by,uuid);
  assert.match(application.applicant_id,uuid); assert.match(document.owner_id,uuid);
  assert.notEqual(company.owner_id, application.applicant_id);
  assert.equal(job.company_id,company.id);
  assert.equal(job.created_by,company.owner_id); // designated synthetic employer fixture
  assert.equal(application.job_id,job.id);
  assert.equal(application.company_id,company.id);
  assert.equal(document.application_id,application.id);
  assert.equal(document.owner_id,application.applicant_id);
  assert.equal(document.storage_path,`${document.owner_id}/${application.id}/cv.pdf`);
  assert.equal(document.content_type,'application/pdf');
  assert.equal(bucket.id,'application-documents');
  assert.equal(bucket.public,false);
  assert.equal(bucket.file_size_limit,10485760);
  assert.deepEqual(bucket.allowed_mime_types,['application/pdf']);
}
function checkBytes(bytes) {
  assert.ok(Buffer.isBuffer(bytes));
  assert.ok(bytes.length>5 && bytes.length<=10485760);
  assert.equal(bytes.subarray(0,5).toString(),'%PDF-');
}
// Caller must supply a fresh private scratch directory owned by the disposable test.
// Fixed filenames, exclusive writes; never uses a path taken from the graph.
export async function writeRecoveryBundle(directory,graph,bytes) {
  checkGraph(graph); checkBytes(bytes);
  await mkdir(directory,{mode:0o700});
  const manifest={format:'pkaajobs-v1-069-synthetic-v1',graph,object:{sha256:hash(bytes),size:bytes.length}};
  await writeFile(join(directory,'object.bin'),bytes,{flag:'wx',mode:0o600});
  await writeFile(join(directory,'manifest.json'),JSON.stringify(manifest)+'\n',{flag:'wx',mode:0o600});
  return {manifestSha256:hash(await readFile(join(directory,'manifest.json'))),objectSha256:manifest.object.sha256};
}
async function readPrivateFile(path) {
  const stat=await lstat(path);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(),'Regular file required');
  assert.equal(stat.mode & 0o077,0,'Private scratch permissions required');
  return readFile(path);
}
export async function readRecoveryBundle(directory,expectedManifestSha256) {
  assert.match(expectedManifestSha256,/^[a-f0-9]{64}$/);
  const dir=await lstat(directory); assert.ok(dir.isDirectory()&&!dir.isSymbolicLink());
  assert.equal(dir.mode&0o077,0);
  const raw=await readPrivateFile(join(directory,'manifest.json'));
  assert.equal(hash(raw),expectedManifestSha256,'Manifest integrity mismatch');
  const manifest=JSON.parse(raw);
  assert.equal(manifest.format,'pkaajobs-v1-069-synthetic-v1');
  checkGraph(manifest.graph);
  const bytes=await readPrivateFile(join(directory,'object.bin')); checkBytes(bytes);
  assert.equal(bytes.length,manifest.object.size,'File size mismatch');
  assert.equal(hash(bytes),manifest.object.sha256,'File integrity mismatch');
  return {graph:manifest.graph,bytes};
}
// Run after the native runner has independently observed the restored records and downloaded object.
// This helper checks content only; it deliberately cannot certify provider permissions.
export function verifyRestoredContent(backup,restoredGraph,restoredBytes) {
  checkGraph(restoredGraph); checkBytes(restoredBytes);
  assert.deepEqual(restoredGraph,backup.graph,'Restored record graph differs');
  assert.equal(hash(restoredBytes),hash(backup.bytes),'Restored private bytes differ');
  return {graphMatch:true,bytesMatch:true,providerPermissionsVerified:false};
}
