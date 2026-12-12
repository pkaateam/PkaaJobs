import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
// Disposable environment evidence only. No hosted operation or release authority.
export function requireIntegratedPostgresVersion(value) {
 if(typeof value!=='string'||! /^(?:[1-9][0-9]{5})$/.test(value)||value.length!==6) throw new Error('Invalid disposable PostgreSQL server version number');
 if(value!=='170011') throw new Error('Unexpected disposable PostgreSQL server version number');
 return value;
}
export function normalizeIntegratedImageEvidence(imageId,repoDigests) {
 if(typeof imageId!=='string'||imageId.length!==71||!/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error('Invalid disposable image ID');
 if(repoDigests!==null&&!Array.isArray(repoDigests)) throw new Error('Invalid disposable repository digests');
 const digests=repoDigests??[];
 if(digests.length>32||digests.some(d=>typeof d!=='string'||d.length>512||!/^([a-z0-9][a-z0-9./:_-]*)@sha256:[a-f0-9]{64}$/.test(d)||d.trim()!==d)) throw new Error('Invalid disposable repository digest');
 return {imageId,repoDigests:[...new Set(digests)].sort(),imageDigestPinned:false};
}

 // Verify observed identity against a previously accepted disposable image.
 // This rejects drift; it does not control the CLI image pull or pin its selector.
 export function requireAcceptedIntegratedImage(imageId,repoDigests,accepted) {
  const observed=normalizeIntegratedImageEvidence(imageId,repoDigests);
  if(observed.imageId!==accepted.imageId||!observed.repoDigests.includes(accepted.repoDigest))throw new Error('Unexpected disposable PostgreSQL image identity');
  return observed;
 }

 // Evidence is an immutable historical observation, not an operational approval.
 export function validateIntegratedImageEvidenceRecord(record) {
  const fields=['revision','runId','jobId','regressionTests','serverVersionNum','imageId','repoDigest','imageDigestPinned','scope','hostedCompatibility','productionApproved'];
  if(record===null||typeof record!=='object'||Array.isArray(record)||Object.keys(record).length!==fields.length||!fields.every(k=>Object.hasOwn(record,k)))throw new Error('Invalid disposable environment evidence record');
  if(typeof record.revision!=='string'||record.revision.length!==40||!/^[a-f0-9]{40}$/.test(record.revision)||![record.runId,record.jobId,record.regressionTests].every(n=>Number.isSafeInteger(n)&&n>0))throw new Error('Invalid disposable environment evidence provenance');
  if(record.serverVersionNum!==170011||record.scope!=='disposable-local-only'||record.hostedCompatibility!=='unverified'||record.imageDigestPinned!==false||record.productionApproved!==false)throw new Error('Invalid disposable environment evidence scope or version');
  if(typeof record.repoDigest!=='string'||!/^public\.ecr\.aws\/supabase\/postgres@sha256:[a-f0-9]{64}$/.test(record.repoDigest))throw new Error('Invalid disposable environment evidence repository');
  normalizeIntegratedImageEvidence(record.imageId,[record.repoDigest]);
  return Object.freeze({...record});
 }

 // Compare two observations against the accepted baseline, without claiming pull pinning.
 export function requireIntegratedEnvironmentContinuity(baseline,current,accepted) {
  if(baseline===null||current===null||typeof baseline!=='object'||typeof current!=='object')throw new Error('Invalid disposable environment observation');
  const evidence=validateIntegratedImageEvidenceRecord(accepted);
  const previousVersion=requireIntegratedPostgresVersion(baseline.version);
  const currentVersion=requireIntegratedPostgresVersion(current.version);
  const previous=requireAcceptedIntegratedImage(baseline.imageId,baseline.repoDigests,evidence);
  const observed=requireAcceptedIntegratedImage(current.imageId,current.repoDigests,evidence);
  if(previousVersion!==currentVersion||previous.imageId!==observed.imageId||JSON.stringify(previous.repoDigests)!==JSON.stringify(observed.repoDigests))throw new Error('Disposable PostgreSQL environment observation changed');
  return {version:currentVersion,...observed};
 }

 // Archive tool compatibility is measured in the existing disposable container.
 // Exact client patch versions are observations, not independently accepted pins.
 export function requireArchiveToolCompatibility(serverVersion,versions) {
  const serverMajor=Number(requireIntegratedPostgresVersion(serverVersion).slice(0,2));
  const tools=['pg_dump','pg_restore'];
  if(versions===null||typeof versions!=='object'||Array.isArray(versions)||Object.keys(versions).length!==tools.length||!tools.every(tool=>Object.hasOwn(versions,tool)))throw new Error('Invalid disposable archive tool evidence');
  const parsed={};
  for(const tool of tools){
   const raw=versions[tool];
   if(typeof raw!=='string'||raw.length>256||raw.trim()!==raw||/[\r\n]/.test(raw))throw new Error('Invalid disposable archive tool version');
   const match=raw.match(new RegExp('^'+tool+' \\(PostgreSQL\\) ([1-9][0-9]*)\\.(0|[1-9][0-9]*)(?: \\([^()]+\\))?$'));
   if(!match||!Number.isSafeInteger(Number(match[1]))||!Number.isSafeInteger(Number(match[2])))throw new Error('Invalid disposable archive tool version');
   if(Number(match[1])!==serverMajor)throw new Error('Unexpected disposable archive tool major version');
   parsed[tool]=match[1]+'.'+match[2];
  }
  if(parsed.pg_dump!==parsed.pg_restore)throw new Error('Disposable archive tool versions disagree');
  return Object.freeze({serverMajor,...parsed,clientVersionPinned:false});
 }

 // An observed client version is enforced after startup, not independently installed or pinned.
 export function requireAcceptedArchiveToolEvidence(observed,record) {
  const keys=['revision','runId','jobId','regressionTests','serverVersionNum','pg_dump','pg_restore','clientVersionPinned','scope','hostedCompatibility','productionApproved'];
  if(record===null||typeof record!=='object'||Array.isArray(record)||Object.keys(record).length!==keys.length||!keys.every(k=>Object.hasOwn(record,k)))throw new Error('Invalid disposable archive evidence record');
  if(typeof record.revision!=='string'||record.revision.length!==40||!/^[a-f0-9]{40}$/.test(record.revision)||![record.runId,record.jobId,record.regressionTests].every(n=>Number.isSafeInteger(n)&&n>0))throw new Error('Invalid disposable archive evidence provenance');
  if(record.serverVersionNum!==170011||record.pg_dump!=='17.11'||record.pg_restore!=='17.11'||record.clientVersionPinned!==false||record.scope!=='disposable-local-only'||record.hostedCompatibility!=='unverified'||record.productionApproved!==false)throw new Error('Invalid disposable archive evidence scope or version');
  if(!observed||observed.serverMajor!==17||observed.pg_dump!==record.pg_dump||observed.pg_restore!==record.pg_restore||observed.clientVersionPinned!==false)throw new Error('Unexpected disposable archive tool version');
  return Object.freeze({...record});
 }

 // Keep synthetic archive integrity evidence in memory; do not log or persist archive hashes.
 export function captureDisposableArchiveIntegrity(archive) {
  if(!Buffer.isBuffer(archive)||archive.length===0||archive.length>=4*1024*1024)throw new Error('Invalid disposable archive bytes');
  return Object.freeze({bytes:archive.length,sha256:createHash('sha256').update(archive).digest('hex')});
 }
 export function requireDisposableArchiveIntegrity(archive,baseline) {
  if(!baseline||!Number.isSafeInteger(baseline.bytes)||typeof baseline.sha256!=='string'||baseline.sha256.length!==64||!/^[a-f0-9]{64}$/.test(baseline.sha256))throw new Error('Invalid disposable archive integrity baseline');
  const actual=captureDisposableArchiveIntegrity(archive);
  if(actual.bytes!==baseline.bytes||actual.sha256!==baseline.sha256)throw new Error('Disposable archive bytes changed');
  return actual;
 }

 // Compare synthetic source schema snapshots without emitting their contents.
 export function requireDisposableRecoverySchemaContinuity(baseline,current) {
  const keys=['rls','forceRls','owner','acl','constraints','indexes'];
  for(const value of [baseline,current]){
   if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||!keys.every(key=>Object.hasOwn(value,key))||typeof value.rls!=='boolean'||typeof value.forceRls!=='boolean'||typeof value.owner!=='string'||!value.owner||!Array.isArray(value.acl)||!Array.isArray(value.constraints)||!Array.isArray(value.indexes))throw new Error('Invalid disposable recovery schema observation');
  }
  if(!isDeepStrictEqual(baseline,current))throw new Error('Disposable recovery schema changed');
 }

 // Read-only comparison of physical column metadata from the disposable recovery harness.
 export function requireDisposableRecoveryColumnContinuity(baseline,current) {
  const keys=['position','name','type','notNull','identity','generated','defaultExpression'];
  for(const columns of [baseline,current]){
   if(!Array.isArray(columns)||columns.length===0||columns.length>1600)throw new Error('Invalid disposable recovery column observation');
   let previous=0;
   const names=new Set();
   for(const column of columns){
    if(!column||typeof column!=='object'||Array.isArray(column)||Object.keys(column).length!==keys.length||!keys.every(key=>Object.hasOwn(column,key))||!Number.isSafeInteger(column.position)||column.position<=previous||typeof column.name!=='string'||!column.name||names.has(column.name)||typeof column.type!=='string'||!column.type||typeof column.notNull!=='boolean'||!['','a','d'].includes(column.identity)||!['','s'].includes(column.generated)||(column.defaultExpression!==null&&typeof column.defaultExpression!=='string'))throw new Error('Invalid disposable recovery column observation');
    previous=column.position;names.add(column.name);
   }
  }
  if(!isDeepStrictEqual(baseline,current))throw new Error('Disposable recovery column metadata changed');
 }

 // Clear the explicitly owned in-memory synthetic archive buffer, including aliased views.
 // This does not claim erasure of child-process copies, allocator memory or hosted data.
 export function clearDisposableArchiveBuffer(archive) {
  if(!Buffer.isBuffer(archive))throw new Error('Invalid disposable archive buffer for cleanup');
  archive.fill(0);
  if(!archive.every(byte=>byte===0))throw new Error('Disposable archive buffer cleanup failed');
 }

 // Validate the historical local acceptance record; no operational authorization is derived.
 export function validateDisposableLocalReadinessEvidence(record) {
  const exactKeys=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
  const top=['revision','runId','jobs','regressionTests','scope','environment','checks','releaseGates'];
  if(!exactKeys(record,top)||typeof record.revision!=='string'||record.revision.length!==40||!/^[a-f0-9]{40}$/.test(record.revision)||!Number.isSafeInteger(record.runId)||record.runId<=0||!Number.isSafeInteger(record.regressionTests)||record.regressionTests<=0||record.scope!=='disposable-local-only')throw new Error('Invalid disposable local readiness provenance or scope');
  if(!exactKeys(record.jobs,['advisor','postgres','localAuth'])||!Object.values(record.jobs).every(n=>Number.isSafeInteger(n)&&n>0)||new Set(Object.values(record.jobs)).size!==3)throw new Error('Invalid disposable local readiness jobs');
  const expectedEnvironment={"node":"22.23.5","supabaseCli":"2.122.1","standaloneServerVersionNum":160016,"integratedServerVersionNum":170011,"integratedImageDigestPinned":false,"pg_dump":"17.11","pg_restore":"17.11","clientVersionPinned":false};
  if(!isDeepStrictEqual(record.environment,expectedEnvironment))throw new Error('Invalid disposable local readiness environment');
  const checks=["physicalRestore","archiveIntegrity","sourceSchemaContinuity","sourceColumnContinuity","restoredColumnEquivalence","ownedArchiveBuffersCleared","exceptionalCleanupRegression","localAuthPrivacy","exactSyntheticCleanup","disposableStackRemoved"];
  if(!exactKeys(record.checks,checks)||!checks.every(key=>record.checks[key]===true))throw new Error('Incomplete disposable local readiness checks');
  const closedGates={"hostedCompatibility":"unverified","hostedRecoveryApproved":false,"retentionApproved":false,"backupErasureVerified":false,"mdmCertified":false,"productionApproved":false};
  if(!isDeepStrictEqual(record.releaseGates,closedGates))throw new Error('Invalid disposable local readiness release gates');
  return Object.freeze({...record,jobs:Object.freeze({...record.jobs}),environment:Object.freeze({...record.environment}),checks:Object.freeze({...record.checks}),releaseGates:Object.freeze({...record.releaseGates})});
 }
