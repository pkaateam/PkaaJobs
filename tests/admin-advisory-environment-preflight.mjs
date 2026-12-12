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
