// Review-only Auth context for the communication router. Provider verification
// and live role lookup are trusted server dependencies, never request metadata.
// Database transaction adapters independently lock and verify actual sessions.
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const roles=['candidate','employer','admin'];
export function createCommunicationAuthContext({enabled=false,verifyCredential,readRoles,now=Date.now}={}){
 if([verifyCredential,readRoles,now].some(f=>typeof f!=='function'))throw Error('Trusted communication Auth configuration required');
 const valid=c=>id(c?.sub)&&id(c.session_id)&&c.role==='authenticated'&&c.is_anonymous===false&&Number.isSafeInteger(c.exp)&&c.exp>now()/1000;
 return async credential=>{
  if(enabled!==true||typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))throw Error('Communication authorization unavailable');
  try{
   const first=await verifyCredential(credential);
   if(!valid(first))throw Error('Unverified identity');
   const result=await readRoles({credential,ownerId:first.sub,sessionId:first.session_id});
   if(result?.ownerId!==first.sub||!Array.isArray(result.roles)||result.roles.length!==1||!roles.includes(result.roles[0]))throw Error('Unambiguous role required');
   const second=await verifyCredential(credential);
   if(!valid(second)||second.sub!==first.sub||second.session_id!==first.session_id||second.exp!==first.exp)throw Error('Identity changed');
   return Object.freeze({ownerId:first.sub,sessionId:first.session_id,role:result.roles[0],verified:true,anonymous:false});
  }catch{throw Error('Communication authorization unavailable');}
 };
}
