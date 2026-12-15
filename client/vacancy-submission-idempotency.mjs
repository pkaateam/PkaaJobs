// Keep an uncertain employer vacancy submission on one UUID for same-page retries.
// This is a client retry guard, not a replacement for database idempotency.
export function createVacancySubmissionIdentity({createId=()=>crypto.randomUUID()}={}){
  if(typeof createId!=='function')throw new TypeError('ID factory required');
  let pending=null;
  return Object.freeze({
    acquire({owner,generation,destination,payload}){
      if(typeof owner!=='string'||!owner.trim()||!Number.isSafeInteger(generation)||generation<0||!['draft','pending'].includes(destination)||!payload||typeof payload!=='object'||Array.isArray(payload))throw new TypeError('Invalid vacancy submission identity');
      const fingerprint=JSON.stringify([destination,payload]);
      if(pending&&pending.owner===owner&&pending.generation===generation){
        if(pending.fingerprint!==fingerprint)throw new Error('A previous vacancy submission is awaiting confirmation. Retry it unchanged before editing or submitting another vacancy.');
        return pending.id;
      }
      const id=createId();
      if(typeof id!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new Error('Unable to create a vacancy reference.');
      pending={owner,generation,fingerprint,id};
      return id;
    },
    confirm({owner,generation,id}){
      if(pending&&pending.owner===owner&&pending.generation===generation&&pending.id===id){pending=null;return true;}
      return false;
    },
    reset(){pending=null;}
  });
}
