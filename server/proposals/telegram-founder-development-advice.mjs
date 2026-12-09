// Deterministic advisory layer only. Does not execute changes or certify release readiness.
export function adviseFounderDevelopment(summary){
 const fallback={priority:'P0',message:'Verification evidence unavailable. Retrieve the current revision and CI results before deciding.'};
 if(!summary||!['verified','pending'].includes(summary.status)||typeof summary.revision!=='string'||!/^[0-9a-f]{40}$/.test(summary.revision))return fallback;
 const {passed,failed,pending}=summary;
 if(![passed,failed,pending].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=3)||passed+failed+pending!==3||(summary.status==='verified')!==(passed===3))return fallback;
 if(failed)return {priority:'P0',message:'Inspect failed workflow jobs and repair confirmed defects. Reverify the exact revision.'};
 if(pending)return {priority:'P0',message:'Complete missing, cancelled or pending CI checks on the current revision. Do not treat them as passed.'};
 return {priority:'P1',message:'Three monitored workflows passed. Review remaining feature acceptance, security and integration gates. Production release is not authorized by this result.'};
}
