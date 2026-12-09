// Trusted server-only composition. No credential from chat, stored token,
// service-role bypass, incident mutation or outbound Telegram requests.
import {createAdministratorRequestAuthorizer} from './administrator-request-authorizer.mjs';
import {createFounderSecurityIncidentReader} from './founder-security-incident-db.mjs';
const id=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const unavailable=()=>Object.freeze({complete:false});
export function createFounderIncidentSnapshotReader({enabled=false,founderId,admissionConnect,incidentConnect,verifyCredential,getCredential,now=Date.now}={}){
 if(enabled!==true)return async()=>unavailable();
 if(!id(founderId)||[admissionConnect,incidentConnect,verifyCredential,getCredential,now].some(f=>typeof f!=='function'))throw Error('Trusted incident snapshot configuration required');
 return async function read(...args){
  if(args.length!==0)return unavailable();
  try{
   const credential=await getCredential();
   if(typeof credential!=='string'||credential.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(credential))throw Error('Founder credential unavailable');
   const valid=c=>{const t=now();return c?.sub===founderId&&c.role==='authenticated'&&c.is_anonymous===false&&id(c.session_id)&&Number.isSafeInteger(t)&&t>=0&&Number.isSafeInteger(c.exp)&&c.exp>t/1000;};
   const initial=await verifyCredential(credential);
   if(!valid(initial))throw Error('Founder identity unavailable');
   const sessionId=initial.session_id;
   // Bind rate admission and evidence read to the identical verified session.
   const verifyBound=async supplied=>{
    if(supplied!==credential)throw Error('Credential changed');
    const fresh=await verifyCredential(supplied);
    if(!valid(fresh)||fresh.session_id!==sessionId)throw Error('Founder session changed');
    return fresh;
   };
   const authorize=createAdministratorRequestAuthorizer({connect:admissionConnect,verifyCredential:verifyBound,now});
   const admission=await authorize(credential);
   if(admission?.actorId!==founderId||admission.allowed!==true)throw Error('Founder admission denied');
   const reader=createFounderSecurityIncidentReader({enabled:true,founderId,connect:incidentConnect,verifyCredential:verifyBound,now});
   return await reader(credential);
  }catch{return unavailable();}
 };
}
