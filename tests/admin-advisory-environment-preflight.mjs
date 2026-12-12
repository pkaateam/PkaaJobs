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
