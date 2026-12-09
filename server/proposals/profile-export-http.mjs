// Inactive provider-neutral profile export proposal. No hosted adapter or route registration.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','Pragma':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Vary':'Origin, Authorization'};
const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers});
const limits={full_name:120,phone:40,location:120,bio:1000,discipline:70,experience:100,education:2000,employment_history:4000,skills:1000,qualifications:2000,job_preferences:2000};
function profileFields(row,owner){
 if(!row||row.id!==owner)throw Error('Unconfirmed profile ownership');
 const profile={};
 for(const [key,max] of Object.entries(limits)){
  if(!Object.hasOwn(row,key))throw Error('Incomplete profile projection');
  const value=row[key];
  if(value!==null&&(typeof value!=='string'||value.length>max))throw Error('Invalid profile projection');
  profile[key]=value;
 }
 return profile;
}
// verifySession must validate a CURRENT non-anonymous provider session including revocation,
// not merely decode JWT claims. admit must be durable, owner/session-bound and rate limited.
// readOwnProfile must use caller-scoped least privilege and ownership enforcement in the data layer.
// The field contract is proposed; adapter must map and verify actual schema before activation.
export function createProfileExportHandler({enabled=false,origin,verifySession,admit,readOwnProfile,now=()=>new Date()}={}){
 return async request=>{
  if(enabled!==true)return reply(503,{status:'unavailable'});
  if(typeof origin!=='string'||!/^https:\/\/[a-z0-9.-]+(?::\d+)?$/i.test(origin)||typeof verifySession!=='function'||typeof admit!=='function'||typeof readOwnProfile!=='function')return reply(503,{status:'unavailable'});
  if(request.method!=='POST')return reply(405,{status:'method_not_allowed'});
  const url=new URL(request.url);
  if(url.origin!==origin||request.headers.get('origin')!==origin)return reply(403,{status:'denied'});
  if(url.pathname!=='/privacy/profile-export')return reply(404,{status:'not_found'});
  if(url.search||request.body!==null)return reply(400,{status:'invalid_request'});
  const credential=request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/)?.[1];
  if(!credential||credential.length>16384)return reply(401,{status:'unauthorized'});
  const valid=s=>s?.verified===true&&s.anonymous===false&&uuid(s.ownerId)&&uuid(s.sessionId);
  try{
   const session=await verifySession(credential);
   if(!valid(session))return reply(403,{status:'denied'});
   const owner=session.ownerId,sessionId=session.sessionId;
   if(await admit({ownerId:owner,sessionId,operation:'profile-export'})!==true)return reply(429,{status:'rate_limited'});
   const stillCurrent=async()=>{const s=await verifySession(credential);return valid(s)&&s.ownerId===owner&&s.sessionId===sessionId;};
   if(!await stillCurrent())return reply(403,{status:'denied'});
   const profile=profileFields(await readOwnProfile({credential,ownerId:owner,sessionId}),owner);
   if(!await stillCurrent())return reply(403,{status:'denied'});
   return reply(200,{status:'ok',schema:'pkaajobs-profile-export-v1',scope:'selected-profile-fields-only',exportedAt:now().toISOString(),profile});
  }catch{return reply(503,{status:'unavailable'});}
 };
}
