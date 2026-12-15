// Independent supervisor attestation boundary; inactive by default.
// No provider, process termination, credential revocation, unlock or retry.
// The trusted binding loader must read an immutable server-owned worker binding.
// The supervisor must independently confirm permanent termination, revocation
// of invocation-specific execution authority, and drain of in-flight work.
import {createPublicKey,verify} from 'node:crypto';
import {validateInvocationEvidenceRequest} from './vacancy-scheduler-reconciliation.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const stamp=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fields=['invocationId','startedAt','workerRunId','supervisorId','evidenceId','terminatedAt','observedAt','permanentTermination','executionAuthorityRevoked','inFlightWorkDrained'];
export function terminationSigningBytes(p){
 if(!exact(p,fields)||![p.invocationId,p.workerRunId,p.supervisorId,p.evidenceId].every(id)||![p.startedAt,p.terminatedAt,p.observedAt].every(stamp)||p.terminatedAt<p.startedAt||p.observedAt<p.terminatedAt||p.permanentTermination!==true||p.executionAuthorityRevoked!==true||p.inFlightWorkDrained!==true)throw Error('Invalid termination attestation');
 // Domain separation and fixed-order array prevent serialization ambiguity.
 return Buffer.from(JSON.stringify(['PkaaJobs:supervisor-termination:v1',...fields.map(k=>p[k])]),'utf8');
}
export function createWorkerTerminationVerifier({enabled=false,supervisorId=null,publicKey=null,loadWorkerBinding,loadAttestation,now=Date.now}={}){
 if(typeof enabled!=='boolean'||[loadWorkerBinding,loadAttestation,now].some(f=>typeof f!=='function'))throw Error('Trusted termination dependencies required');
 let key=null;
 if(enabled){
  if(!id(supervisorId)||typeof publicKey!=='string'||publicKey.length>4096)throw Error('Trusted supervisor configuration required');
  key=createPublicKey(publicKey);
  if(key.asymmetricKeyType!=='ed25519')throw Error('Unsupported supervisor verification key');
 }
 return async input=>{
  if(!enabled)throw Error('Termination verification unavailable');
  const ref=validateInvocationEvidenceRequest(input);
  try{
   const binding=await loadWorkerBinding(ref);
   if(!exact(binding,['invocationId','startedAt','workerRunId','supervisorId'])||binding.invocationId!==ref.invocationId||binding.startedAt!==ref.startedAt||!id(binding.workerRunId)||binding.supervisorId!==supervisorId)throw Error('Worker binding unavailable');
   const envelope=await loadAttestation({...binding});
   if(!exact(envelope,['payload','signature'])||typeof envelope.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(envelope.signature))throw Error('Invalid supervisor envelope');
   const p=envelope.payload,bytes=terminationSigningBytes(p),sig=Buffer.from(envelope.signature,'base64url');
   if(sig.length!==64||sig.toString('base64url')!==envelope.signature||!verify(null,bytes,key,sig))throw Error('Unverified supervisor attestation');
   if(Object.keys(binding).some(k=>p[k]!==binding[k]))throw Error('Mismatched worker evidence');
   const time=now();
   if(!Number.isSafeInteger(time)||time<Date.parse(p.observedAt)||time-Date.parse(p.observedAt)>60000)throw Error('Stale supervisor attestation');
   return {...ref,evidenceId:p.evidenceId,terminatedAt:p.terminatedAt,observedAt:p.observedAt,workerTerminationVerified:true,reconciliationAuthorized:false,admissionReleaseAuthorized:false,executionAuthorized:false,retryAuthorized:false,publicationEnabled:false};
  }catch{throw Error('Independent worker termination unconfirmed');}
 };
}
