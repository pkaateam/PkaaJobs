// Review-only provider adapter. Trusted SDK verification and live database lookup required.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function createDisputeProviderAuth({enabled=false,getUser,getClaims,readLiveIdentity,now=Date.now}={}){
 const verifyCredential=async token=>{
  if(enabled!==true||[getUser,getClaims,readLiveIdentity,now].some(f=>typeof f!=='function')||typeof token!=='string'||token.length>16384||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token))return null;
  try{
   const verified=await getClaims(token),user=await getUser(token);
   const c=verified?.data?.claims,u=user?.data?.user;
   if(verified?.error||user?.error||!uuid(c?.sub)||!uuid(c?.session_id)||c.role!=='authenticated'||c.is_anonymous!==false||!Number.isSafeInteger(c.exp)||c.exp<=now()/1000||u?.id!==c.sub||u.is_anonymous!==false)return null;
   const live=await readLiveIdentity({credential:token,ownerId:c.sub,sessionId:c.session_id});
   if(live?.ownerId!==c.sub||live.sessionId!==c.session_id||live.active!==true||!Array.isArray(live.roles)||live.roles.length!==1||!['candidate','employer'].includes(live.roles[0]))return null;
   return Object.freeze({sub:c.sub,session_id:c.session_id,role:'authenticated',is_anonymous:false,exp:c.exp});
  }catch{return null;}
 };
 const readRoles=async ({credential,ownerId,sessionId}={})=>{
  const c=await verifyCredential(credential);
  if(!c||c.sub!==ownerId||c.session_id!==sessionId)return null;
  try{const live=await readLiveIdentity({credential,ownerId,sessionId});
   if(live?.ownerId!==ownerId||live.sessionId!==sessionId||live.active!==true||!Array.isArray(live.roles)||live.roles.length!==1||!['candidate','employer'].includes(live.roles[0]))return null;
   return {ownerId,roles:[live.roles[0]]};
  }catch{return null;}
 };
 return Object.freeze({verifyCredential,readRoles});
}
