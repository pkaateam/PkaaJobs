// Review-only founder incident evidence reader. Existing aggregate RPC only.
import {deriveFounderSecurityIncidentInsights} from './founder-security-incident-intelligence.mjs';
import {createVerifiedTransaction,isTransactionConnectionPoisoned} from './verified-admin-transaction.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createFounderSecurityIncidentReader({enabled=false,founderId,connect,verifyCredential,now=Date.now}={}){
 if(!id(founderId)||[connect,verifyCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted incident reader configuration required');
 return async function read(credential){
  if(enabled!==true||typeof credential!=='string'||!credential||credential.length>16384)throw Error('Security incident evidence unavailable');
  const valid=c=>{const t=now();return c?.sub===founderId&&c.role==='authenticated'&&c.is_anonymous===false&&id(c.session_id)&&Number.isSafeInteger(t)&&t>=0&&Number.isSafeInteger(c.exp)&&c.exp>t/1000;};
  const initial=await verifyCredential(credential);
  if(!valid(initial))throw Error('Security incident evidence unavailable');
  const sessionId=initial.session_id;
  const verifyBound=async token=>{const fresh=await verifyCredential(token);if(!valid(fresh)||fresh.session_id!==sessionId)throw Error('Security incident evidence unavailable');return fresh;};
  const transaction=createVerifiedTransaction({verifyCredential:verifyBound,now,requireLiveSession:true});
  const db=await connect();let committed=false;
  try{
   const snapshot=await transaction(db,credential,founderId,async client=>{
    const result=await client.query('select public.admin_security_incident_summary() as summary');
    if(result?.rows?.length!==1||!Object.hasOwn(result.rows[0]??{},'summary'))throw Error('Incident summary unavailable');
    const summary=result.rows[0].summary;
    deriveFounderSecurityIncidentInsights({complete:true,summary},{now});
    // Only the known aggregate fields can cross the adapter boundary.
    const keys=['as_of','total','open','investigating','resolved','active_critical','active_high','created_24h'];
    return Object.freeze({complete:true,summary:Object.freeze(Object.fromEntries(keys.map(k=>[k,summary[k]])))});
   });
   committed=true;await verifyBound(credential);
   deriveFounderSecurityIncidentInsights(snapshot,{now});
   return snapshot;
  }finally{await db.release(!committed||isTransactionConnectionPoisoned(db));}
 };
}
